#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const adminUrl = process.env.ADMIN_DATABASE_URL || process.env.DATABASE_URL;
if (!adminUrl) {
  console.error('CRITICAL: ADMIN_DATABASE_URL or DATABASE_URL must be set for database migrations.');
  process.exit(1);
}

const appDbPassword = process.env.SWITCHYARD_APP_DB_PASSWORD;
if (!appDbPassword || appDbPassword.length < 16) {
  console.error('CRITICAL: SWITCHYARD_APP_DB_PASSWORD must be set (>= 16 characters) so runtime connects as least-privilege role switchyard_app.');
  process.exit(1);
}

if (/[\0\r\n]/.test(appDbPassword)) {
  console.error('CRITICAL: SWITCHYARD_APP_DB_PASSWORD contains invalid control characters.');
  process.exit(1);
}

console.log('Running Prisma migrations with administrative database credentials...');
execFileSync(
  process.execPath,
  ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema=apps/api/prisma/schema.prisma'],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: adminUrl,
    },
  }
);

const prisma = new PrismaClient({ datasources: { db: { url: adminUrl } } });
try {
  const escapedPassword = appDbPassword.replace(/'/g, "''");
  await prisma.$executeRawUnsafe(
    `ALTER ROLE "switchyard_app" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '${escapedPassword}';`
  );

  const roles = await prisma.$queryRaw`
    SELECT rolname, rolsuper, rolcanlogin
    FROM pg_roles
    WHERE rolname = 'switchyard_app';
  `;
  const role = Array.isArray(roles) ? roles[0] : null;
  if (!role || role.rolsuper !== false || role.rolcanlogin !== true) {
    throw new Error('Failed to verify least-privilege role switchyard_app configuration');
  }
  console.log('Verified least-privilege runtime role switchyard_app (rolsuper=false, rolcanlogin=true).');
} finally {
  await prisma.$disconnect();
}
