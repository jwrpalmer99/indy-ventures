import { MODULE_ID } from "./constants.js";
import { onVentureActionRequest, onVentureRollPrompt, onVentureRollResponse, registerChatHooks } from "./chat.js";
import { registerDaeIntegration } from "./dae.js";
import { processActorVenturesFromBastionMessage, receiveTurnPrompt, receiveTurnResponse } from "./engine.js";
import { moduleWarn } from "./logger.js";
import { registerSettings } from "./settings.js";
import { registerFacilitySheetHooks, registerModuleApi, registerModuleTemplates } from "./sheet.js";
import { initializeSharedBastion, registerSharedBastionHooks } from "./shared-bastion.js";
import { onStandardBoonActionRequest, registerStandardBoonHooks } from "./standard-boons.js";

Hooks.once("init", async () => {
  registerSettings();
  registerDaeIntegration();
  await registerModuleTemplates();
  registerSharedBastionHooks();
  registerFacilitySheetHooks();
  registerStandardBoonHooks();
  registerChatHooks();
});

Hooks.once("ready", async () => {
  if (game.system.id !== "dnd5e") {
    moduleWarn("This module only supports the dnd5e system.");
    return;
  }

  await initializeSharedBastion();
  registerModuleApi();
  game.modules.get(MODULE_ID).api.retryTurn = async message => {
    if (!game.user.isGM || !message?.getFlag(MODULE_ID, "incomplete")) return;
    const actor = message.getAssociatedActor?.() ?? game.actors.get(message.speaker?.actor);
    if (actor?.getFlag(MODULE_ID, "standardBoons")?.turnId !== message.uuid) {
      throw new Error("Only the current bastion turn can be retried.");
    }
    return processActorVenturesFromBastionMessage(message);
  };
});

Hooks.on("createChatMessage", async (message, options, userId) => {
  if (game.system.id !== "dnd5e") return;
  const prompt = message.getFlag(MODULE_ID, "prompt");
  if (prompt) {
    if (!message.author?.isGM || !userId || message.author.id !== userId || userId !== prompt.gmUserId
      || !prompt.requestId || prompt.targetUserId !== game.user.id
      || !message.whisper?.some(user => (user.id ?? user) === game.user.id)) return;
    if (prompt.type === "ventureRollPrompt") return onVentureRollPrompt(prompt);
    return receiveTurnPrompt(prompt);
  }
  const request = message.getFlag(MODULE_ID, "actionRequest");
  if (request) {
    if (!game.user.isGM || request.gmUserId !== game.user.id || !request.requestId
      || !userId || message.author?.id !== userId || !message.whisper?.some(user => (user.id ?? user) === game.user.id)) return;
    const payload = { ...request, userId };
    try {
      if (request.type === "ventureActionRequest") await onVentureActionRequest(payload);
      else if (request.type === "standardBoonActionRequest") await onStandardBoonActionRequest(payload);
      else if (request.type === "ventureRollResponse") onVentureRollResponse(payload);
      else receiveTurnResponse(payload);
    } finally {
      await message.delete({ render: false });
    }
    return;
  }
  if(!message.getFlag(MODULE_ID,"managedBatch"))await processActorVenturesFromBastionMessage(message);
});
