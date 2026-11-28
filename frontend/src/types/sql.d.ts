// `.sql` files are imported as strings (metro.config.js; jest.config.ts).
declare module '*.sql' {
  const sql: string;
  export default sql;
}
