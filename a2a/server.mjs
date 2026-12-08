import { pathToFileURL } from 'node:url';
import { createA2AServer } from './agent.mjs';

export { createA2AServer } from './agent.mjs';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createA2AServer();
  const port = Number(process.env.A2A_PORT || 8042);
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local QA A2A listening at http://127.0.0.1:${server.address().port}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
