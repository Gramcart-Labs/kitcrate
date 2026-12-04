import { getSupportedAgents, listSkills } from 'skills';
import { stat } from 'node:fs/promises';
async function main() {
  const agents = getSupportedAgents();
  const existing: string[] = [];
  for (const a of agents) {
    if (!a.globalSkillsDir) continue;
    try { await stat(a.globalSkillsDir); existing.push(a.id); } catch {}
  }
  console.log('agents with a global dir:', existing.length, existing.join(', '));
  const s = Date.now();
  const r = await listSkills({ scope: 'global', agents: existing });
  console.log(`listSkills(existing agents): ${Date.now() - s} ms, ${r.skills.length} skills`);
  const sample = r.skills.find((x) => x.name === 'account-activity');
  console.log('account-activity agents:', sample?.agents.join(','));
}
main();
