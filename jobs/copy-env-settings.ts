import { prisma } from '../app/db.server.js';
import { copySettingsFromEnv } from '../app/models/siteSetting.server.js';

// Not a scheduled job: `start:production` runs this before the site, bot and
// scheduler start, so the IDs that moved from env vars to /admin/settings are
// already there when the first of them reads one. It can be removed, along with
// copySettingsFromEnv, once those env vars are off the server.
copySettingsFromEnv(process.env)
  .then(keys => {
    if (keys.length > 0) {
      console.log(`Copied settings from env vars: ${keys.join(', ')}`);
    }
  })
  // A setting that didn't copy can be typed in on /admin/settings, so this must
  // not keep the site from starting.
  .catch(error => {
    console.error('Could not copy settings from env vars:', error);
  })
  .finally(() => prisma.$disconnect());
