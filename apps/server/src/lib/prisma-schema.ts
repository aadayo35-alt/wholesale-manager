/**
 * Reads the models and fields declared in a Prisma schema file.
 *
 * Prisma writes a formatted copy of the schema next to the generated client,
 * so the two files never look the same. Comparing the models and their fields
 * therefore tells whether the generated client is behind the schema, no
 * matter how the file happens to be formatted.
 */
import { readFileSync } from 'node:fs';

export function modelsAndFieldsFromSchema(schemaPath: string): Map<string, Set<string>> {
  const content = readFileSync(schemaPath, 'utf8');
  const models = new Map<string, Set<string>>();

  let current: Set<string> | null = null;
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('//')) continue;

    const modelStart = /^model\s+([A-Za-z][A-Za-z0-9_]*)\s*\{/.exec(line);
    if (modelStart) {
      const name = modelStart[1];
      if (name) {
        current = new Set<string>();
        models.set(name, current);
      }
      continue;
    }

    if (line.startsWith('}')) {
      current = null;
      continue;
    }

    // A field is written as "name Type", while block attributes such as
    // "@@index" start with an "@".
    const field = /^([A-Za-z][A-Za-z0-9_]*)\s+[A-Za-z]/.exec(line);
    if (current && field?.[1]) {
      current.add(field[1]);
    }
  }

  return models;
}

/** The models and fields that the generated client does not know yet. */
export function findMissing(
  schema: Map<string, Set<string>>,
  generated: Map<string, Set<string>>,
): string[] {
  const missing: string[] = [];
  for (const [model, fields] of schema) {
    const generatedFields = generated.get(model);
    if (!generatedFields) {
      missing.push(model);
      continue;
    }
    for (const field of fields) {
      if (!generatedFields.has(field)) {
        missing.push(`${model}.${field}`);
      }
    }
  }
  return missing;
}
