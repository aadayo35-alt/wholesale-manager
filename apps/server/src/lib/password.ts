/**
 * Password hashing.
 *
 * bcrypt is used because it is pure JavaScript (via `bcryptjs`) and therefore
 * installs without a native toolchain or compiler on the customer's Windows
 * machine - a hard requirement for a fully offline installation.
 */
import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
