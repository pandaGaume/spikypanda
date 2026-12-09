/**
 * Rendering a dashboard tile to a PNG, in the page that draws it.
 *
 * A tile is not one canvas. uPlot draws its plot and axes on a canvas, but the
 * tile header, the legend, the knobs and the markdown cells are HTML. So the
 * first method renders the tile as it stands: the subtree is cloned with every
 * computed style written inline, each canvas replaced by an image of its
 * pixels, and the result drawn through an SVG `foreignObject`. Inline styles are
 * required, not a detail: an SVG image is isolated from the page's style
 * sheets, and a clone without them renders as unstyled text.
 *
 * If the browser refuses that path (a tainted canvas, a decode error), the
 * second method composes the tile's canvases at their positions on the tile
 * background. It loses the HTML parts, and the result says which method was
 * used, so a reader knows when the header or legend is missing.
 */

/** A rendered tile. `png` is base64 without the data URL prefix. */
export interface WidgetImage {
    readonly png: string;
    /** Size of the tile on screen, in CSS pixels. The PNG is `scale` times larger. */
    readonly width: number;
    readonly height: number;
    readonly method: "dom" | "canvas";
    /** Why the DOM method was not used, when it was not. */
    readonly fallbackReason?: string;
}

/** Renders one element. Injected into the controller, so tests run without a browser. */
export type WidgetRasterizer = (element: HTMLElement, scale: number) => Promise<WidgetImage>;

const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "TEMPLATE"]);

export const rasterizeElement: WidgetRasterizer = async (element, scale) => {
    const rect = element.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width <= 0 || height <= 0) throw new Error("the tile has no size on screen; open the dashboard panel");
    const background = backgroundOf(element);
    try {
        return { png: await renderThroughForeignObject(element, width, height, scale, background), width, height, method: "dom" };
    } catch (error) {
        const fallbackReason = error instanceof Error ? error.message : String(error);
        return { png: composeCanvases(element, rect, width, height, scale, background), width, height, method: "canvas", fallbackReason };
    }
};

async function renderThroughForeignObject(element: HTMLElement, width: number, height: number, scale: number, background: string): Promise<string> {
    const clone = cloneWithStyles(element) as HTMLElement;
    // The tile content is absolutely placed inside its grid item. Detached
    // from the grid, it must sit at the origin with its on-screen size.
    Object.assign(clone.style, { position: "relative", left: "0", top: "0", right: "auto", bottom: "auto", margin: "0", transform: "none", width: `${width}px`, height: `${height}px` });
    const markup = new XMLSerializer().serializeToString(clone);
    const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
        `<foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const { canvas, context } = surface(width, height, scale, background);
    context.drawImage(image, 0, 0, width, height);
    // Throws a SecurityError on a tainted canvas: the caller falls back.
    return base64Of(canvas);
}

function composeCanvases(element: HTMLElement, rect: DOMRect, width: number, height: number, scale: number, background: string): string {
    const { canvas, context } = surface(width, height, scale, background);
    for (const source of Array.from(element.querySelectorAll("canvas"))) {
        const box = source.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) context.drawImage(source, box.left - rect.left, box.top - rect.top, box.width, box.height);
    }
    return base64Of(canvas);
}

/** Deep clone with computed styles inline; canvases become images of their pixels. */
function cloneWithStyles(source: Element): Node {
    if (source instanceof HTMLCanvasElement) {
        const image = document.createElement("img");
        image.src = source.toDataURL("image/png");
        copyComputedStyle(source, image);
        return image;
    }
    const clone = source.cloneNode(false) as Element;
    copyComputedStyle(source, clone);
    // Form values live in properties, not attributes, and a clone drops them.
    if (source instanceof HTMLTextAreaElement) clone.textContent = source.value;
    if (source instanceof HTMLInputElement) clone.setAttribute("value", source.value);
    for (const child of Array.from(source.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
            if (!SKIPPED_TAGS.has((child as Element).tagName.toUpperCase())) clone.appendChild(cloneWithStyles(child as Element));
        } else if (child.nodeType === Node.TEXT_NODE) {
            clone.appendChild(child.cloneNode(false));
        }
    }
    return clone;
}

function copyComputedStyle(source: Element, target: Element): void {
    const computed = getComputedStyle(source);
    const style = (target as HTMLElement | SVGElement).style;
    if (!style) return;
    for (let i = 0; i < computed.length; i++) {
        const name = computed[i];
        style.setProperty(name, computed.getPropertyValue(name), computed.getPropertyPriority(name));
    }
}

/** The first opaque background up the tree, so a transparent tile is not rendered on black. */
function backgroundOf(element: HTMLElement): string {
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        const color = getComputedStyle(node).backgroundColor;
        if (color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
    }
    return "#ffffff";
}

function surface(width: number, height: number, scale: number, background: string): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D canvas context in this page");
    context.scale(scale, scale);
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    return { canvas, context };
}

/** Renders an SVG document to PNG at `scale`, on a transparent background unless the SVG paints one. */
export type SvgRasterizer = (svg: string, width: number, height: number, scale: number) => Promise<string>;

export const rasterizeSvg: SvgRasterizer = async (svg, width, height, scale) => {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D canvas context in this page");
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    return base64Of(canvas);
};

function base64Of(canvas: HTMLCanvasElement): string {
    return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}
