import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionError } from '../commands/shots.mjs';

test('a failed action names its step and says what to check', () => {
  const action = ['click', 'text=Enter'];
  const timeout = new Error('locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for locator');
  assert.equal(
    actionError(2, 4, action, timeout),
    'action 3 of 4, ["click","text=Enter"]: nothing on the page matched "text=Enter" within 10 s, or it stayed hidden or covered. Check the selector on the page, or add a wait step before it',
  );
  const other = new Error('locator.selectOption: Error: Element is not a <select> element\nCall log: …');
  assert.equal(actionError(0, 1, ['select', 'div', 'a'], other), 'action 1 of 1, ["select","div","a"]: locator.selectOption: Error: Element is not a <select> element');
});
