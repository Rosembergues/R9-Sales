// Gera api/whatsapp.js (função da Vercel do bot de WhatsApp) a partir de server/whatsappWebhook.ts.
//
// Tudo vai num arquivo só (regras de preço incluídas): o projeto é "type": "module" e a Vercel
// não resolve sozinha imports sem extensão entre arquivos .ts. Uso: npm run bot:build
// (roda também no npm run empacotar). Não edite api/whatsapp.js à mão.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/whatsappWebhook.ts'],
  outfile: 'api/whatsapp.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'warning',
  legalComments: 'none',
  banner: { js: '// ARQUIVO GERADO por scripts/build-bot.mjs a partir de server/whatsappWebhook.ts. Não edite.' },
});
console.log('api/whatsapp.js gerado.');
