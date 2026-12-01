require('reflect-metadata');
const { join } = require('node:path');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { Auth } = require('./auth');
const { AuthController, HealthController, WorkspaceController, DomainErrorFilter, SessionGuard } = require('./controllers');
const { Store } = require('./store');

class AppModule {}
Module({
  controllers: [AuthController, HealthController, WorkspaceController],
  providers: [
    SessionGuard,
    {
      provide: Store,
      useFactory: () => new Store(process.env.MAGEA_DB_PATH ?? join(__dirname, '../data/magea.sqlite')),
    },
    { provide: Auth, inject: [Store], useFactory: (store) => new Auth(store) },
  ],
})(AppModule);

async function createApp() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new DomainErrorFilter());
  app.use((request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    const fetchSite = request.headers['sec-fetch-site'];
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (isMutation && (fetchSite === 'cross-site' || fetchSite === 'same-site')) {
      return response.status(403).json({ statusCode: 403, message: 'Origem da solicitação não permitida.' });
    }
    next();
  });
  return app;
}

if (require.main === module) {
  createApp()
    .then((app) => app.listen(Number(process.env.MAGEA_API_PORT ?? 4000), process.env.MAGEA_API_HOST ?? '127.0.0.1'))
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { createApp };
