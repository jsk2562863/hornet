export const combineSubscription = (subscribes) => (listener) => {
    const unsubscribes = subscribes.map((subscribe) => subscribe(listener));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
};
//# sourceMappingURL=combineSubscription.js.map