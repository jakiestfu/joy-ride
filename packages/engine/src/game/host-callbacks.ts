/** Host code is observational: exceptions never escape into simulation or resource cleanup. */
export function invokeHost<Args extends unknown[], Result>(
  report: (error: unknown) => void,
  callback: ((...args: Args) => Result) | undefined,
  ...args: Args
): Result | undefined {
  try {
    return callback?.(...args);
  } catch (error) {
    try {
      report(error);
    } catch (reportError) {
      console.error('Joy Ride host callback error reporting failed.', reportError);
    }
    return undefined;
  }
}
