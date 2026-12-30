import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { edit, chooseSites, view, actorLabels, bindActorTips } = await import(
  "../scripts/bastions/manager.js"
);
test("both editors, one revision", async () => {
  const { store, r, actors } = world();
  let refreshed = false;
  await edit(store, 0, (reg) => (reg.sites[A].location = "Sharn"));
  await assert.rejects(
    edit(
      store,
      0,
      (reg) => (reg.sites[A].location = "stale"),
      () => (refreshed = true),
    ),
  );
  assert.equal(refreshed, true);
  assert.equal(store.data.registry.revision, 1);
  assert.equal(store.data.registry.sites[A].location, "Sharn");
  assert.equal(await chooseSites(r, [A, B, e], actors, async () => null), null);
  assert.equal(view(r, actors, A, []).selected.host, A);
});
test("membership validation and a missing character leave data intact", async () => {
  const { store } = world();
  await assert.rejects(edit(store, 0, (r) => r.sites[A].members.push(c)));
  assert.equal(store.data.registry.revision, 0);
});
test("only duplicate names need a suffix, extended if the last four characters collide", () => {
  const first = "Actor.12345678901A1234", second = "Actor.12345678901B1234";
  const actors = new Map([[first,{ name:"Mira" }],[second,{ name:"Mira" }],[a,{ name:"Bren" }]]);
  const label = actorLabels(actors);
  assert.equal(label(a),"Bren");
  assert.equal(label(first),"Mira · A1234");
  assert.equal(label(second),"Mira · B1234");
  actors.get(second).name = "Oren";
  assert.equal(actorLabels(actors)(first),"Mira");
});
test("site names, members, and turn selections keep separate UUIDs", async () => {
  const { r, actors } = world();
  actors.get(a).name = "Mira Vale";
  actors.get(e).name = "Tess Wyn";
  r.sites[A].location = r.sites[B].location = "Workshop";
  const data = view(r, actors, A, []);
  assert.equal(data.list[0].title, "Workshop · A");
  assert.equal(data.list[1].title, "Workshop · B");
  assert.deepEqual(data.list[0].roster[0], {id:a,label:"Mira Vale"});
  assert.deepEqual(data.selected.add, [{value:e,label:"Tess Wyn"}]);
  const selected = await chooseSites(r,[A,B,e],actors,async (_,title,{entries},action,read)=>{
    assert.equal(entries[1].label,"Workshop · B");
    assert.deepEqual(entries[0].members[0],{id:a,label:"Mira Vale"});
    assert.equal(entries[2].label,"Tess Wyn");
    const form = new FormData();
    form.append("host",entries[1].id);
    return read(form);
  });
  assert.deepEqual(selected,[B]);
  actors.delete(a);
  assert.equal(view(r,actors,A,[]).list[0].roster[0].label,"Missing actor");
});
test("the selected option's full actor ID stays in the tooltip and clears on reset", () => {
  const select = {selectedOptions:[{title:a}]};
  bindActorTips({querySelectorAll:()=>[select]});
  assert.equal(select.title,a);
  select.selectedOptions = [{title:b}];
  select.onchange();
  assert.equal(select.title,b);
  select.selectedOptions = [];
  select.onchange();
  assert.equal(select.title,"");
});
