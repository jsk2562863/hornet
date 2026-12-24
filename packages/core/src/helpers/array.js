export function isNotNull(a) {
    return a !== null;
}
export function isNotUndefined(a) {
    return a !== undefined;
}
export function isNotNullOrUndefined(a) {
    return a !== null && a !== undefined;
}
export const closedRange = (start, end, step) => {
    const result = [];
    for (let i = start; i <= end; i += step) {
        result.push(i);
    }
    return result;
};
export const map = (fn) => (array) => array.map(fn);
export function filter(fn) {
    return (array) => array.filter(fn);
}
export function some(fn) {
    return (array) => array.some(fn);
}
//# sourceMappingURL=array.js.map