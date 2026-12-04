import { createServer } from "./http/server.js";

const port = Number(process.env.PORT ?? 3000);

createServer().listen(port, () => {
  console.log(`Payment API listening on http://localhost:${port}`);
});
