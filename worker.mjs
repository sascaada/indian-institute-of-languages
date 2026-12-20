import {makeApp} from './core.mjs';

export class Office {
  constructor(ctx,env) { this.handle=makeApp(ctx.storage,env); }
  async fetch(request) {
    const response=await this.handle(request);
    console.log(JSON.stringify({event:'request',method:request.method,status:response.status}));
    return response;
  }
}
export default {
  fetch(request,env){
    const id=env.OFFICE.idFromName('iil');
    return env.OFFICE.get(id).fetch(request);
  }
};
