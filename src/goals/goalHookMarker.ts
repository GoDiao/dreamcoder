export const GOAL_HOOK_MARKER = '<dreamcoder-goal-hook>'
export const MAX_GOAL_CONTINUATIONS = 10
export const GOAL_LIMIT_OUTPUT_PREFIX = `Continued ${MAX_GOAL_CONTINUATIONS} times in a row; the evaluator says this is still missing: `

export function isGoalPromptHookCommand(command: string | undefined): boolean {
  return typeof command === 'string' && command.includes(GOAL_HOOK_MARKER)
}
