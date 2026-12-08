import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_TOOLBAR } from '../src/commands.js';

// Give a fresh test profile the optional buttons exercised by that suite.
export function includeToolbarCommands(profile, ...commands) {
  const data = join(profile, 'Data');
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'toolbar.json'), JSON.stringify({ toolbarItems: [...DEFAULT_TOOLBAR, '|', ...commands] }));
}
