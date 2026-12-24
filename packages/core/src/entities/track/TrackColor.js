export const trackColorToCSSColor = (color) => `rgba(${color.red}, ${color.green}, ${color.blue}, ${color.alpha / 0xff})`;
export const trackColorToVec4 = (color) => [
    color.red / 0xff,
    color.green / 0xff,
    color.blue / 0xff,
    color.alpha / 0xff,
];
//# sourceMappingURL=TrackColor.js.map