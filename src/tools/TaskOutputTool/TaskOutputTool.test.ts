import { describe, expect, test } from 'bun:test'
import { TaskOutputTool } from './TaskOutputTool.js'

function contextWithRunningTask(controller: AbortController) {
  const state = {
    tasks: {
      'task-1': {
        id: 'task-1',
        type: 'local_shell',
        status: 'running',
        description: 'a long command',
      },
    },
  }

  return {
    getAppState: () => state as never,
    setAppState: () => {},
    abortController: controller,
  } as never
}

describe('waiting for a background task', () => {
  test('a stopped wait says the task keeps running', async () => {
    const controller = new AbortController()
    controller.abort()

    const call = TaskOutputTool.call(
      { task_id: 'task-1', block: true, timeout: 5000 } as never,
      contextWithRunningTask(controller),
      (async () => ({ behavior: 'allow' })) as never,
      undefined as never,
      undefined as never,
    )

    await expect(call).rejects.toThrow(
      'The wait was interrupted. The task keeps running.',
    )
  })
})
