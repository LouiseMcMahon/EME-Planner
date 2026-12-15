// drizzle-kit: `npm run db:generate` writes a new migration into server/db/migrations from changes in server/db/schema.js.
// Never use `drizzle-kit push` on a real database: migrations are applied by server/db/migrate.js.
module.exports = { dialect: 'postgresql', schema: './server/db/schema.js', out: './server/db/migrations' };
