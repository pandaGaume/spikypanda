/** Resolve a declared input, including members of a variadic port family. */
export function declaredPortFor<T extends { slot: string | number }>(declared: ReadonlyArray<T> | undefined, slot: string | number): T | undefined {
    if (!declared) return undefined;
    const exact = declared.find((port) => port.slot === slot);
    if (exact) return exact;
    const family = String(slot).replace(/_?\d+$/, "");
    return declared.find((port) => typeof port.slot === "string" && port.slot.replace(/_?\d+$/, "") === family);
}
