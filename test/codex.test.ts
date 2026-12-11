import test from 'node:test'
import assert from 'node:assert/strict'
import { codexAgent, openAIInvocation } from '../src/codex.ts'

const image = 'sha256:' + 'a'.repeat(64)

test('Codex selects OpenAI and supports the default or an explicit model', () => {
  const args = openAIInvocation(image)
  assert.ok(args.includes('model_provider="openai"'))
  assert.ok(args.includes('shell_environment_policy.inherit="none"'))
  assert.ok(!args.includes('--oss') && !args.includes('--model'))
  const explicit = openAIInvocation(image, 'example-model')
  assert.equal(explicit[explicit.indexOf('--model') + 1], 'example-model')
  assert.ok(args.includes('forced_login_method="chatgpt"'))
  assert.ok(args.includes('permissions.anvil.filesystem={"/var/lib/anvil-codex/auth.json"="deny"}'))
  assert.throws(() => codexAgent(image, 'bridge', '--oss'), /model ID/)
})
