/**
 * Runs user-written regular expressions with a time limit, so a pattern that
 * backtracks badly cannot stall the process. Server-only: import as
 * `@arkenbot/shared/regex`.
 */
import vm from 'node:vm';

export const MAX_PATTERN_LENGTH = 500;
export const REGEX_TIMEOUT_MS = 50;

const script = new vm.Script('new RegExp(pattern, flags).test(input)');
const context = vm.createContext(Object.create(null));

export type RegexResult = 'match' | 'no-match' | 'timeout' | 'invalid';

export function testRegex(pattern: string, flags: string, input: string, timeoutMs = REGEX_TIMEOUT_MS): RegexResult {
  Object.assign(context, { pattern, flags, input });
  try {
    return script.runInContext(context, { timeout: timeoutMs }) ? 'match' : 'no-match';
  } catch (err) {
    return (err as { code?: string }).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? 'timeout' : 'invalid';
  }
}
