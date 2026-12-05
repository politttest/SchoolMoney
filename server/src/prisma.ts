import { PrismaClient } from '@prisma/client';

// BigInt (kwoty w groszach) nie serializuje się domyślnie do JSON
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function () {
  return this.toString();
};

export const prisma = new PrismaClient();
