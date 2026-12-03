/**
 * Whether prompts can be shown and answered. Both ends must be a terminal: a
 * piped stdin has no one to answer, and a piped stdout cannot draw the prompt.
 */
export function isInteractive(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}
