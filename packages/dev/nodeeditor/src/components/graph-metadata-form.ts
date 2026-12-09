import { checkMetadata, grammarFor, updateMetadata, type IMcpGrammar, type IMetadata, type MetadataPatch } from "spikypanda-core";

/** What the form reads and writes: the graph viewer, or anything holding graph-core metadata. */
export interface MetadataHolder {
    metadata: IMetadata | undefined;
}

/** The plain-text fields of `IMetadata`. */
export type MetadataTextField = "name" | "displayName" | "description";

/** The fields of an `IMcpGrammar`. */
export type GrammarTextField = "description" | "instructions";

/** Which grammar a client in a locale receives, as `grammarFor` chooses it. */
export interface GrammarResolution {
    /** `exact`: its own translation; `language`: the translation of its language; `default`: `grammar`; `none`: no grammar applies. */
    readonly source: "exact" | "language" | "default" | "none";
    /** The translation used, for `exact` and `language`. */
    readonly locale?: string;
}

/**
 * The logic of the graph metadata section of the property panel, with no DOM,
 * so it is tested on its own. The DOM view (`GraphMetadataSection`) only reads
 * values from here and calls the `commit*` methods on blur.
 *
 * Every write goes through graph-core: a patch for the one field that
 * changed, `updateMetadata` to apply it, `checkMetadata` on the result, and
 * the holder is written only when there is no problem. An empty text means
 * the field is absent, so the saved document never holds empty strings.
 *
 * The grammar tab in use is `activeLocale`: `null` for the default `grammar`,
 * a locale code for a translation in `grammars`.
 */
export class GraphMetadataForm {
    private _activeLocale: string | null = null;

    public constructor(private readonly _holder: MetadataHolder) {}

    /** The metadata as the holder has it now. */
    public get metadata(): IMetadata | undefined {
        return this._holder.metadata;
    }

    /** The grammar tab in use: `null` for the default grammar. */
    public get activeLocale(): string | null {
        return this._activeLocale !== null && this.locales().includes(this._activeLocale) ? this._activeLocale : null;
    }

    public set activeLocale(locale: string | null) {
        this._activeLocale = locale;
    }

    /** Locale codes of the translations, sorted. */
    public locales(): string[] {
        return Object.keys(this.metadata?.grammars ?? {}).sort();
    }

    public text(field: MetadataTextField): string {
        return this.metadata?.[field] ?? "";
    }

    /** A grammar field of the active tab, or of `locale` when given (`null` = default grammar). */
    public grammarText(field: GrammarTextField, locale: string | null = this.activeLocale): string {
        return this._grammarOf(locale)?.[field] ?? "";
    }

    /** Write a text field. Returns the problems; nothing is written when there is one. */
    public commitText(field: MetadataTextField, value: string): string[] {
        const trimmed = field === "name" ? value.trim() : value;
        return this._apply({ [field]: trimmed.length > 0 ? trimmed : null });
    }

    /**
     * Write a grammar field of the active tab (or of `locale`). The grammar is
     * replaced as a whole, with the other field kept. An emptied default
     * grammar is removed; an emptied translation stays as `{}`, so its tab
     * stays until it is removed on purpose.
     */
    public commitGrammar(field: GrammarTextField, value: string, locale: string | null = this.activeLocale): string[] {
        const next: IMcpGrammar = { ...(this._grammarOf(locale) ?? {}) };
        if (value.length > 0) next[field] = value;
        else delete next[field];
        if (locale === null) return this._apply({ grammar: Object.keys(next).length > 0 ? next : null });
        return this._apply({ grammars: { ...(this.metadata?.grammars ?? {}), [locale]: next } });
    }

    /** Add an empty translation and make it the active tab. Never pre-filled from `grammar`. */
    public addLocale(code: string): string[] {
        const locale = code.trim();
        if (locale.length === 0 || /\s/.test(locale)) return ["Enter a locale code without spaces, such as fr or fr-CA"];
        if (this.locales().includes(locale)) return [`The ${locale} translation is already there`];
        const problems = this._apply({ grammars: { ...(this.metadata?.grammars ?? {}), [locale]: {} } });
        if (problems.length === 0) this._activeLocale = locale;
        return problems;
    }

    /** Remove a translation; the default grammar becomes the active tab. */
    public removeLocale(locale: string): string[] {
        const grammars = { ...(this.metadata?.grammars ?? {}) };
        if (!(locale in grammars)) return [];
        delete grammars[locale];
        const problems = this._apply({ grammars: Object.keys(grammars).length > 0 ? grammars : null });
        if (problems.length === 0 && this._activeLocale === locale) this._activeLocale = null;
        return problems;
    }

    /** Which grammar a client in `locale` receives. */
    public resolution(locale: string): GrammarResolution {
        const metadata = this.metadata;
        const chosen = grammarFor(metadata, locale);
        if (!chosen) return { source: "none" };
        const translations = metadata?.grammars ?? {};
        if (translations[locale] === chosen) return { source: "exact", locale };
        const language = locale.split("-")[0];
        if (language !== locale && translations[language] === chosen) return { source: "language", locale: language };
        return { source: "default" };
    }

    /** `extensions` as indented JSON, or an empty string when there are none. */
    public extensionsText(): string {
        const extensions = this.metadata?.extensions;
        return extensions && Object.keys(extensions).length > 0 ? JSON.stringify(extensions, null, 2) : "";
    }

    private _grammarOf(locale: string | null): IMcpGrammar | undefined {
        return locale === null ? this.metadata?.grammar : this.metadata?.grammars?.[locale];
    }

    private _apply(patch: MetadataPatch): string[] {
        const next = updateMetadata(this.metadata, patch);
        const problems = next ? checkMetadata(next) : [];
        if (problems.length === 0) this._holder.metadata = next;
        return problems;
    }
}
