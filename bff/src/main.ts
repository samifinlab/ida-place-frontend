import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, loadConfig } from './config';
import { createBff } from './server';

/** Point d'entrée du BFF (`node bff/dist/main.js`, sous PM2 `ida-bff`). */
try {
  // Variables du fichier `.env` du répertoire de lancement (production : /opt/ida-place/bff/.env, droits 600) ;
  // une variable déjà posée dans l'environnement garde sa valeur.
  const envFile = join(process.cwd(), '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig();
  const { server } = createBff(config);
  server.listen(config.port, config.listenHost, () => {
    process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), event: 'bff_started', listen: `${config.listenHost}:${config.port}`, api: config.apiUpstream })}\n`);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
} catch (err) {
  process.stderr.write(`${err instanceof ConfigError ? err.message : String(err)}\n`);
  process.exit(1);
}
