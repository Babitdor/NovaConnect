import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLibrary, createParser } from '@openuidev/lang-core';

import { formFields, formMessage, list, num } from '../src/lib/openuiData.ts';
import { buildLibrary } from '../src/lib/openuiSchema.ts';

// Written the way NovaDesk's agents are told to write it: positional arguments.
const PROGRAM = `root = Stack([intro, group, form])
intro = Text("Hello")
group = Section("Numbers", [chart, table, picks])
chart = Chart("bar", ["Q1"], [{name: "Sales", data: [3]}])
table = Table(["Name"], [["a"]])
picks = Choices(["Yes", "No"])
form = Form("Survey", [{name: "n", label: "Name", type: "text"}])`;

test('a desktop program parses against the phone library', () => {
  const library = buildLibrary(createLibrary, () => null);
  const { root, meta } = createParser(library.toJSONSchema(), 'Stack').parse(PROGRAM);
  assert.deepEqual(meta.errors, []);
  const children = root!.props.children as { typeName: string }[];
  assert.deepEqual(children.map((c) => c.typeName), ['Text', 'Section', 'Form']);
});

test('odd model data is made safe, and a form sends what NovaDesk sends', () => {
  assert.equal(num('x'), 0);
  assert.deepEqual(list('nope'), []);
  const fields = formFields([{ name: 'a', label: 'Agree', type: 'checkbox' }, { name: 'b', type: 'select' }]);
  assert.equal(fields[1].type, 'text');
  assert.equal(formMessage('Survey', fields, { a: true, b: '' }), 'Survey:\n- Agree: yes\n- b: (blank)');
});
