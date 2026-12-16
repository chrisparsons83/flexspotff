declare global {
  namespace NodeJS {
    interface ProcessEnv {
      AWS_BUCKET: string;
      AWS_REGION: string;
      AWS_ENDPOINT: string;
      AWS_ACCESS_KEY_ID: string;
      AWS_SECRET_ACCESS_KEY: string;
      DATABASE_URL: string;
      DISCORD_CLIENT_ID: string;
      DISCORD_SECRET: string;
      FORCE_ADMIN: string;
      SENTRY_DSN: string;
      SESSION_SECRET: string;
      SLEEPER_AUTH_TOKEN?: string;
      WEBSITE_URL: string;
    }
  }

  interface Window {
    ENV: {
      NODE_ENV: string;
    };
  }
}

// If this file has no import/export statements (i.e. is a script)
// convert it into a module by adding an empty export statement.
export {};
