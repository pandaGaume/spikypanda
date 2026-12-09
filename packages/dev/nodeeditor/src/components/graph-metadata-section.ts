import type { IMetadata } from "spikypanda-core";
import { GraphMetadataForm, type GrammarTextField, type MetadataHolder, type MetadataTextField } from "./graph-metadata-form";

/** A metadata holder that also signals its changes: the graph viewer. */
export interface ObservableMetadataHolder extends MetadataHolder {
    readonly onMetadataChangedObservable?: {
        add(callback: (metadata: IMetadata | undefined) => void): unknown;
        remove(observer: unknown): boolean;
    };
}

export interface GraphMetadataSectionOptions {
    /** Inputs read-only, no add or remove of translations. */
    readOnly?: boolean;
}

/**
 * The graph metadata section of the property panel, shown when nothing is
 * selected (see docs/architecture/graph-metadata-panel.md). A thin view over
 * `GraphMetadataForm`: it renders the values, commits a field when the user
 * leaves it, and shows graph-core's problems under the field.
 *
 * Changes made elsewhere (MCP, file load, drill-down) re-render the section,
 * except while one of its fields has focus: the user's text is kept, a note
 * says the metadata changed elsewhere, and the section re-renders when the
 * focus leaves it.
 */
export class GraphMetadataSection {
    private readonly _form: GraphMetadataForm;
    private readonly _root: HTMLDivElement;
    private readonly _readOnly: boolean;
    private _observer: unknown = null;
    private _committing = false;
    private _pending = false;
    private _note: HTMLDivElement | null = null;

    public constructor(host: HTMLElement, private readonly _holder: ObservableMetadataHolder, options: GraphMetadataSectionOptions = {}) {
        this._form = new GraphMetadataForm(_holder);
        this._readOnly = options.readOnly === true;
        this._root = document.createElement("div");
        this._root.className = "ne-graph-metadata";
        host.appendChild(this._root);
        this._root.addEventListener("focusout", (event) => {
            const next = (event as FocusEvent).relatedTarget as Node | null;
            if (this._pending && (!next || !this._root.contains(next))) this.render();
        });
        this._observer = _holder.onMetadataChangedObservable?.add(() => this._onExternalChange()) ?? null;
        this.render();
    }

    public dispose(): void {
        if (this._observer && this._holder.onMetadataChangedObservable) this._holder.onMetadataChangedObservable.remove(this._observer);
        this._observer = null;
        this._root.remove();
    }

    public render(): void {
        this._pending = false;
        this._root.innerHTML = "";
        this._note = null;

        const grid = this._el("div", "ne-property-editor-grid");
        this._root.appendChild(grid);
        grid.appendChild(this._textRow("Name", "name", { mono: true, placeholder: "pitch-sweep" }));
        grid.appendChild(this._textRow("Display name", "displayName", { placeholder: "Pitch sweep" }));
        grid.appendChild(this._textRow("Description", "description", { rows: 3, placeholder: "What this graph models, in a sentence or two." }));

        const subhead = this._el("div", "ne-property-editor-subhead", "MCP grammar");
        this._root.appendChild(subhead);
        this._root.appendChild(this._tabs());
        const active = this._form.activeLocale;
        const grammarGrid = this._el("div", "ne-property-editor-grid");
        this._root.appendChild(grammarGrid);
        grammarGrid.appendChild(this._grammarRow("What it does", "description", 3, "Sweeps the pitch of a motor and records its current."));
        grammarGrid.appendChild(this._grammarRow("How to drive it", "instructions", 6, "1. Set pitch on the Scene node.\n2. Run 2 s.\n3. Read the current widget."));
        grammarGrid.appendChild(this._resolutionLine(active));

        const extensions = this._form.extensionsText();
        if (extensions) {
            const details = document.createElement("details");
            details.className = "ne-graph-metadata-extensions";
            const count = Object.keys(this._form.metadata?.extensions ?? {}).length;
            details.appendChild(this._el("summary", "", `Extensions (${count})`));
            details.appendChild(this._el("pre", "", extensions));
            this._root.appendChild(details);
        }
    }

    // ── Rows ───────────────────────────────────────────────────────────

    private _textRow(label: string, field: MetadataTextField, options: { mono?: boolean; rows?: number; placeholder?: string }): HTMLElement {
        const value = this._form.text(field);
        return this._row(label, value, options, (text) => this._form.commitText(field, text));
    }

    private _grammarRow(label: string, field: GrammarTextField, rows: number, placeholder: string): HTMLElement {
        const locale = this._form.activeLocale;
        return this._row(label, this._form.grammarText(field, locale), { rows, placeholder, mono: field === "instructions" }, (text) => this._form.commitGrammar(field, text, locale));
    }

    private _row(label: string, value: string, options: { mono?: boolean; rows?: number; placeholder?: string }, commit: (text: string) => string[]): HTMLElement {
        const row = this._el("label", "ne-property-editor-row");
        row.appendChild(this._el("span", "ne-property-editor-row-label", label));
        const input = options.rows ? document.createElement("textarea") : document.createElement("input");
        if (input instanceof HTMLTextAreaElement) input.rows = options.rows!;
        else input.type = "text";
        input.className = "ne-graph-metadata-input" + (options.mono ? " is-mono" : "");
        input.value = value;
        input.readOnly = this._readOnly;
        if (!this._readOnly && options.placeholder) input.placeholder = options.placeholder;
        row.appendChild(input);
        const error = this._el("div", "ne-graph-metadata-error");
        row.appendChild(error);
        if (this._readOnly) return row;

        let committed = value;
        const save = (): void => {
            if (input.value === committed) return;
            const problems = this._commit(() => commit(input.value));
            error.textContent = problems.join("; ");
            row.classList.toggle("has-error", problems.length > 0);
            if (problems.length === 0) {
                committed = input.value;
                this._refreshResolution();
            }
        };
        input.addEventListener("input", () => {
            error.textContent = "";
            row.classList.remove("has-error");
        });
        input.addEventListener("blur", save);
        if (input instanceof HTMLInputElement) {
            input.addEventListener("keydown", (event) => {
                if (event.key === "Enter") save();
                if (event.key === "Escape") {
                    input.value = committed;
                    error.textContent = "";
                    row.classList.remove("has-error");
                }
            });
        }
        return row;
    }

    // ── Grammar tabs ───────────────────────────────────────────────────

    private _tabs(): HTMLElement {
        const bar = this._el("div", "ne-graph-metadata-tabs");
        bar.setAttribute("role", "tablist");
        const active = this._form.activeLocale;
        const tab = (label: string, locale: string | null): void => {
            const button = this._el("button", "ne-graph-metadata-tab" + (active === locale ? " is-active" : ""), label) as HTMLButtonElement;
            button.type = "button";
            button.setAttribute("role", "tab");
            button.setAttribute("aria-selected", String(active === locale));
            button.addEventListener("click", () => {
                this._form.activeLocale = locale;
                this.render();
            });
            bar.appendChild(button);
        };
        tab("Default", null);
        for (const locale of this._form.locales()) tab(locale, locale);

        if (this._readOnly) return bar;

        const add = this._el("button", "ne-graph-metadata-tab is-add", "+") as HTMLButtonElement;
        add.type = "button";
        add.title = "Add a translation";
        add.setAttribute("aria-label", "Add a translation");
        bar.appendChild(add);

        const form = this._el("div", "ne-graph-metadata-add");
        const code = document.createElement("input");
        code.type = "text";
        code.className = "ne-graph-metadata-input is-mono";
        code.placeholder = "fr-CA";
        code.setAttribute("aria-label", "Locale code");
        const ok = this._el("button", "ne-graph-metadata-button", "Add") as HTMLButtonElement;
        ok.type = "button";
        const error = this._el("div", "ne-graph-metadata-error");
        form.append(code, ok, error);
        form.hidden = true;
        const submit = (): void => {
            const problems = this._commit(() => this._form.addLocale(code.value));
            if (problems.length > 0) {
                error.textContent = problems.join("; ");
                return;
            }
            this.render();
        };
        add.addEventListener("click", () => {
            form.hidden = !form.hidden;
            if (!form.hidden) code.focus();
        });
        ok.addEventListener("click", submit);
        code.addEventListener("keydown", (event) => {
            if (event.key === "Enter") submit();
            if (event.key === "Escape") form.hidden = true;
        });
        code.addEventListener("input", () => (error.textContent = ""));

        const wrap = this._el("div", "");
        wrap.append(bar, form);
        return wrap;
    }

    private _resolutionLine(active: string | null): HTMLElement {
        const line = this._el("div", "ne-graph-metadata-resolution");
        line.dataset.locale = active ?? "";
        this._fillResolution(line, active);
        if (active !== null && !this._readOnly) {
            const remove = this._el("button", "ne-graph-metadata-button is-danger", "Remove") as HTMLButtonElement;
            remove.type = "button";
            remove.title = `Remove the ${active} translation`;
            let armed = false;
            remove.addEventListener("click", () => {
                if (!armed) {
                    armed = true;
                    remove.textContent = `Remove ${active}?`;
                    return;
                }
                this._commit(() => this._form.removeLocale(active));
                this.render();
            });
            remove.addEventListener("blur", () => {
                armed = false;
                remove.textContent = "Remove";
            });
            line.appendChild(remove);
        }
        return line;
    }

    private _fillResolution(line: HTMLElement, active: string | null): void {
        const text = line.querySelector(".ne-graph-metadata-resolution-text") ?? line.insertBefore(this._el("span", "ne-graph-metadata-resolution-text"), line.firstChild);
        if (active === null) {
            text.textContent = this._form.metadata?.grammar ? "Clients in a locale with no translation get this grammar." : "No default grammar: clients in a locale with no translation get none.";
            return;
        }
        const instructions = this._form.grammarText("instructions", active);
        text.textContent = instructions ? `Clients in ${active} get this translation.` : `Clients in ${active} get no instructions: they are not taken from Default.`;
    }

    private _refreshResolution(): void {
        const line = this._root.querySelector<HTMLElement>(".ne-graph-metadata-resolution");
        if (!line) return;
        const locale = line.dataset.locale ? line.dataset.locale : null;
        this._fillResolution(line, locale);
    }

    // ── Changes ────────────────────────────────────────────────────────

    /** Run a write of this section: its own change notification must not re-render it. */
    private _commit(write: () => string[]): string[] {
        this._committing = true;
        try {
            return write();
        } finally {
            this._committing = false;
        }
    }

    private _onExternalChange(): void {
        if (this._committing) return;
        if (this._root.contains(document.activeElement)) {
            this._pending = true;
            if (!this._note) {
                this._note = this._el("div", "ne-graph-metadata-note", "The metadata changed elsewhere. It shows when you leave this field.");
                this._root.insertBefore(this._note, this._root.firstChild);
            }
            return;
        }
        this.render();
    }

    private _el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }
}
