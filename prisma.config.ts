import 'dotenv/config';
import { defineConfig } from 'prisma/config';

const cliDatasourceUrl =
  process.env.DIRECT_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  undefined;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  ...(cliDatasourceUrl
    ? {
        datasource: {
          url: cliDatasourceUrl,
        },
      }
    : {}),
});
