/** True for a 24-character hexadecimal MongoDB id. */
export const objectIdValid = (value: string): boolean => /^[a-f\d]{24}$/i.test(value);
