export const combineMutators = (...mutators) => (events) => {
    return mutators.map((mutator) => mutator(events));
};
//# sourceMappingURL=higherOrder.js.map