/**
 * Reads the models and the database columns declared in a Prisma schema file.
 *
 * Prisma writes a formatted copy of the schema next to the generated client,
 * so the two files never look the same. Comparing the models and their
 * columns therefore tells whether the generated client or the database is
 * behind the schema, no matter how the file happens to be formatted.
 *
 * Only the columns are collected. A relation (for example
 * `sales Sale[]`) is not a column of the table, so it must not be compared.
 */
import { readFileSync } from 'node:fs';

/** One field of a model: its name and its type. */
interface Field {
  name: string;
  type: string;
}

/** The fields of every model of a schema file. */
function fieldsOfSchema(schemaPath: string): Map<string, Field[]> {
  const content = readFileSync(schemaPath, 'utf8');
  const models = new Map<string, Field[]>();

  let current: Field[] | null = null;
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('//')) continue;

    const modelStart = /^model\s+([A-Za-z][A-Za-z0-9_]*)\s*\{/.exec(line);
    if (modelStart) {
      const name = modelStart[1];
      if (name) {
        current = [];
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
    const field = /^([A-Za-z][A-Za-z0-9_]*)\s+([A-Za-z][A-Za-z0-9_]*)/.exec(line);
    if (current && field?.[1] && field[2]) {
      current.push({ name: field[1], type: field[2] });
    }
  }

  return models;
}

/**
 * The models and their columns.
 *
 * A field whose type is another model is a relation and therefore not a
 * column of the table.
 */
export function modelsAndFieldsFromSchema(schemaPath: string): Map<string, Set<string>> {
  const fields = fieldsOfSchema(schemaPath);
  const modelNames = new Set(fields.keys());

  const result = new Map<string, Set<string>>();
  for (const [model, modelFields] of fields) {
    const columns = new Set<string>();
    for (const field of modelFields) {
      // "Sale[]" and "Sale?" are relations and therefore not columns. Every
      // other type is a scalar or an enum, which both become a column.
      const baseType = field.type.replace(/\[\]$/, '').replace(/\?$/, '');
      if (modelNames.has(baseType)) continue;
      columns.add(field.name);
    }
    result.set(model, columns);
  }

  return result;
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
