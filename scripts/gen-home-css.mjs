#!/usr/bin/env node
// Writes src/styles/screens/home-gives-way.css from the table in src/ui/home-arrangement.ts (#3294). Run after a change of the table;
// tests/unit/ui/home-arrangement.test.ts fails while the committed file is stale.
import { writeFileSync } from 'node:fs';
import { createModuleServer } from './asset-boot.mjs';

const server = await createModuleServer();
try {
  const { givesWayCss } = await server.ssrLoadModule('/src/ui/home-arrangement.ts');
  writeFileSync('src/styles/screens/home-gives-way.css', givesWayCss());
} finally {
  await server.close();
}
