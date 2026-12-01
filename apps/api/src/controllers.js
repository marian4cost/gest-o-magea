const {
  Body, Catch, Controller, Get, HttpCode, Inject, Injectable, Param, Patch, Post, Req, Res, UseGuards,
} = require('@nestjs/common');
const { Auth } = require('./auth');
const { Store } = require('./store');
const { DomainError } = require('./validation');

class DomainErrorFilter {
  catch(error, host) {
    host.switchToHttp().getResponse().status(error.status).json({
      statusCode: error.status,
      message: error.message,
    });
  }
}
Catch(DomainError)(DomainErrorFilter);

class SessionGuard {
  constructor(auth) {
    this.auth = auth;
  }
  canActivate(context) {
    this.auth.authenticate(context.switchToHttp().getRequest());
    return true;
  }
}
Injectable()(SessionGuard);
Inject(Auth)(SessionGuard, undefined, 0);

// Apply Nest's decorators explicitly so API scripts can run directly on Node.js.
function route(controller, method, decorator, parameters = [], status) {
  const target = controller.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(target, method);
  decorator(target, method, descriptor);
  if (status) HttpCode(status)(target, method, descriptor);
  parameters.forEach((parameter, index) => parameter(target, method, index));
}

class AuthController {
  constructor(auth) {
    this.auth = auth;
  }
  login(body, request, response) {
    return this.auth.login(body, request, response);
  }
  logout(request, response) {
    return this.auth.logout(request, response);
  }
}
Controller('auth')(AuthController);
Inject(Auth)(AuthController, undefined, 0);
route(AuthController, 'login', Post('login'), [Body(), Req(), Res({ passthrough: true })], 200);
route(AuthController, 'logout', Post('logout'), [Req(), Res({ passthrough: true })], 200);

class HealthController {
  health() {
    return { status: 'ok' };
  }
}
Controller()(HealthController);
route(HealthController, 'health', Get('health'));

class WorkspaceController {
  constructor(store) {
    this.store = store;
  }
  workspace() {
    return this.store.workspace();
  }
  createProduct(body) {
    return this.store.saveProduct(body);
  }
  updateProduct(productId, body) {
    return this.store.saveProduct(body, productId);
  }
  createMaterial(body) {
    return this.store.saveMaterial(body);
  }
  updateMaterial(materialId, body) {
    return this.store.saveMaterial(body, materialId);
  }
  createClient(body) {
    return this.store.saveClient(body);
  }
  updateClient(clientId, body) {
    return this.store.saveClient(body, clientId);
  }
  createSale(body) {
    return this.store.createSale(body);
  }
  cancelSale(saleId) {
    return this.store.cancelSale(saleId);
  }
  createExpense(body) {
    return this.store.createExpense(body);
  }
  createMovement(body) {
    return this.store.createMovement(body);
  }
}
Controller()(WorkspaceController);
UseGuards(SessionGuard)(WorkspaceController);
Inject(Store)(WorkspaceController, undefined, 0);
route(WorkspaceController, 'workspace', Get('workspace'));
route(WorkspaceController, 'createProduct', Post('products'), [Body()]);
route(WorkspaceController, 'updateProduct', Patch('products/:id'), [Param('id'), Body()]);
route(WorkspaceController, 'createMaterial', Post('materials'), [Body()]);
route(WorkspaceController, 'updateMaterial', Patch('materials/:id'), [Param('id'), Body()]);
route(WorkspaceController, 'createClient', Post('clients'), [Body()]);
route(WorkspaceController, 'updateClient', Patch('clients/:id'), [Param('id'), Body()]);
route(WorkspaceController, 'createSale', Post('sales'), [Body()]);
route(WorkspaceController, 'cancelSale', Post('sales/:id/cancel'), [Param('id')], 200);
route(WorkspaceController, 'createExpense', Post('expenses'), [Body()]);
route(WorkspaceController, 'createMovement', Post('movements'), [Body()]);

module.exports = { AuthController, HealthController, WorkspaceController, DomainErrorFilter, SessionGuard };
