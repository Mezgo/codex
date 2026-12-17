#!/usr/bin/env node
const { spawn } = require('node:child_process');

async function main() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 1024 * 1024) throw new Error('La solicitud supera el límite permitido.');
  }
  let task;
  try { task = JSON.parse(input); } catch { throw new Error('La entrada debe ser un objeto JSON.'); }
  if (!task || typeof task !== 'object' || Array.isArray(task) ||
      typeof task.request !== 'string' || !task.request.trim() ||
      !['none', 'supabase'].includes(task.persistence) ||
      (task.constraints !== undefined && (!Array.isArray(task.constraints) || task.constraints.some((x) => typeof x !== 'string' || !x.trim()))) ||
      Object.keys(task).some((key) => !['request', 'persistence', 'constraints'].includes(key))) {
    throw new Error('Indica la solicitud completa y persistence: none o supabase; constraints es una lista opcional.');
  }
  const decision = task.persistence === 'supabase'
    ? 'El usuario solicitó buscar y guardar los resultados en Supabase. Conserva esa intención hasta verificar y comunicar el resultado del guardado.'
    : 'El usuario solicitó solo buscar: no guardes ni persistas los resultados.';
  const constraints = (task.constraints || []).map((item) => `- ${item}`).join('\n') || '- Ninguna adicional.';
  const prompt = `Usa la skill ai-radar-news-signals. La siguiente es la solicitud completa del usuario:\n\n${task.request}\n\nDecisión explícita de persistencia: ${task.persistence}\n${decision}\n\nRestricciones de la tarea:\n${constraints}\n\nSi alguna instrucción entra en conflicto, no supongas autorización para escribir; comunica la discrepancia.\n`;
  const child = spawn('codex', ['exec', '-c', 'sandbox_workspace_write.network_access=true', '-'], { stdio: ['pipe', 'inherit', 'inherit'] });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => resolve(signal ? 1 : status));
  });
  process.exitCode = code ?? 1;
}

main().catch((error) => {
  console.error(`No se pudo iniciar la búsqueda: ${error.message}`);
  process.exitCode = 1;
});
