import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

process.env.MAX_SESSION_ATTACHMENT_MB = '0.0001'; // ~105 bytes
process.env.MAX_SESSION_TOOL_IMAGE_MB = '0.0001';

const { AttachmentStore } = await import('../server/src/attachments.ts');
const { ToolImageStore } = await import('../server/src/toolImages.ts');
const { HttpError } = await import('../server/src/util.ts');

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'claude-web-quota-'));
}

test('attachment upload stops at the per-session quota', () => {
  const root = tempRoot();
  try {
    const store = new AttachmentStore(root);
    const first = store.save('s1', {
      name: 'a.png',
      mimeType: 'image/png',
      dataBase64: PNG_BASE64,
    });
    assert.equal(store.usage('s1'), first.size);
    assert.throws(
      () =>
        store.save('s1', {
          name: 'b.png',
          mimeType: 'image/png',
          dataBase64: PNG_BASE64,
        }),
      (error: unknown) => error instanceof HttpError && error.statusCode === 413,
    );
    assert.equal(store.read('s1', first.id).meta.name, 'a.png');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('tool images stop at the per-session quota without failing the result', () => {
  const root = tempRoot();
  try {
    const store = new ToolImageStore(root);
    const content = () => [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_BASE64 } },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG_BASE64 } },
    ];
    const refs = store.saveFromContent('s1', content());
    assert.equal(refs.length, 1);
    assert.equal(store.usage('s1'), refs[0].size);
    assert.equal(store.read('s1', refs[0].id).meta.name, refs[0].name);
    assert.deepEqual(store.saveFromContent('s1', content()), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
