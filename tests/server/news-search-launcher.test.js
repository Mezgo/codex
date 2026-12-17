const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, chmodSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve, delimiter } = require('node:path');

const launcher = resolve(__dirname, '../../scripts/run-news-search.js');

function run(input, exitCode = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'airadar-cli-test-'));
  const fake = join(dir, 'codex');
  writeFileSync(fake, `#!/usr/bin/env node\nlet input='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{console.log(JSON.stringify({args:process.argv.slice(2),input}));process.exit(${exitCode})});\n`);
  chmodSync(fake, 0o700);
  try {
    return spawnSync(process.execPath, [launcher], {
      input, encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` }
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('entrega a la CLI la solicitud completa, el guardado y las restricciones sin usar argumentos de shell', () => {
  const request = 'Busca las últimas noticias de IA en paralelo y guarda los resultados.\nNo uses producción. $(no-ejecutar)';
  const result = run(JSON.stringify({ request, persistence: 'supabase', constraints: ['Solo base local'] }));
  assert.equal(result.status, 0);
  const child = JSON.parse(result.stdout);
  assert.deepEqual(child.args, ['exec', '-c', 'sandbox_workspace_write.network_access=true', '-']);
  assert.ok(child.input.includes(request));
  assert.ok(child.input.includes('supabase'));
  assert.ok(child.input.includes('Solo base local'));
});

test('una búsqueda sin guardado transmite explícitamente esa decisión', () => {
  const request = 'Busca noticias de IA';
  const result = run(JSON.stringify({ request, persistence: 'none' }));
  assert.equal(result.status, 0);
  const child = JSON.parse(result.stdout);
  assert.ok(child.input.includes(request));
  assert.match(child.input, /no (guard|persist)/i);
});

test('rechaza entrada inválida o sin decisión explícita antes de iniciar Codex', () => {
  for (const input of ['{}', '{', JSON.stringify({ request: 'Busca noticias' }), JSON.stringify({ request: ' ', persistence: 'none' })]) {
    const result = run(input);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
  }
});

test('propaga el fallo de la sesión hija', () => {
  const result = run(JSON.stringify({ request: 'Busca noticias', persistence: 'none' }), 7);
  assert.equal(result.status, 7);
});
