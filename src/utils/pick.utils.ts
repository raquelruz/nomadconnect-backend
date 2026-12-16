export const pick = <T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Partial<Pick<T, K>> => {
    const result: Partial<Pick<T, K>> = {};
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            result[key] = obj[key];
        }
    }
    return result;
};