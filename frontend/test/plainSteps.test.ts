import assert from "node:assert/strict";
import test from "node:test";
import { nameStep, plainApproval, plainStep } from "../src/lib/plainSteps";

test("steps read as plain words", () => {
  const cases = {
    'Clicked on "Buy now"': 'Clicked "Buy now"',
    'Clicked on "#buy"': "Clicked an item on the page",
    'Click "[name="q"]"': "Click an item on the page",
    'Click "#list a[href="/x"]": Nothing visible matches "#list a[href="/x"]"': "Click an item on the page: Nothing visible matches an item on the page",
    'Skipped: Click "#buy"': "Skipped: Click an item on the page",
    'Clicked on "button.buy"': "Clicked an item on the page",
    'Clicked "Form a group"': 'Clicked "Form a group"',
    'Clicked "Node.js"': 'Clicked "Node.js"',
    "Waited 200ms": "Waited for the page",
    "Wait for network idle": "Wait for the page",
    "Navigated to https://example.com/a": "Opened example.com/a",
    "Typed into #email": "Typed into a field",
    'Type "a@b.c" into input[type="email"]': 'Type "a@b.c" into a field',
    "Typed into Email": "Typed into Email",
    "Scrolled down by 500px": "Scrolled down",
    'Click "Buy": Timed out': 'Click "Buy": Timed out',
    "Pressed key \"Enter\"": "Pressed key \"Enter\"",
  };
  for (const [detail, words] of Object.entries(cases)) assert.equal(plainStep(detail), words);
});

test("an approval hides only a code selector, and page text can't rename the step", () => {
  assert.equal(plainApproval('Click "#buy" — "Buy now"'), 'Click "Buy now"');
  for (const exact of ['Click "Pay $900" — "Cancel"', 'Click "#buy" — "x" — "Cancel"', 'Click "#buy"', 'Type "hi" into #note — "Send"']) {
    assert.equal(plainApproval(exact), exact);
  }
});

test("later events use the name that was approved", () => {
  const asked = { description: 'Click "#buy" — "Buy now"' };
  assert.equal(nameStep('Skipped: Click "#buy"', asked), 'Skipped: Click "Buy now"');
  assert.equal(nameStep('Clicked on "#buy"', asked), 'Clicked on "Buy now"');
  assert.equal(nameStep('Click "#other"', asked), 'Click "#other"');
  assert.equal(nameStep('Click "#buy"', null), 'Click "#buy"');
});
