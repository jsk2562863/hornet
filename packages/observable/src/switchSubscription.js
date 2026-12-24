// Re-subscribes to the latest inner observable whenever the outer observable emits.
export const switchSubscription = (outerSubscribe, getInnerSubscribe) => {
    return (listener) => {
        let innerUnsubscribe = null;
        const resubscribe = () => {
            innerUnsubscribe?.();
            innerUnsubscribe = getInnerSubscribe()?.(listener) ?? null;
        };
        const outerUnsubscribe = outerSubscribe(() => {
            resubscribe();
        });
        resubscribe();
        return () => {
            innerUnsubscribe?.();
            outerUnsubscribe();
        };
    };
};
//# sourceMappingURL=switchSubscription.js.map