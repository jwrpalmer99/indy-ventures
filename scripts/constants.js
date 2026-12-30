export const MODULE_ID = "indy-ventures";

export const TEMPLATE_PATHS = {
  facilityDetails: "modules/indy-ventures/templates/item/details-venture.hbs",
  chatSummary: "modules/indy-ventures/templates/chat/venture-summary.hbs",
  boonEditor: "modules/indy-ventures/templates/dialog/boon-editor.hbs",
  bastionSelection:"modules/indy-ventures/templates/dialog/bastion-selection.hbs",
  bastionChange:"modules/indy-ventures/templates/dialog/bastion-change.hbs",
  sharedBastionConfig: "modules/indy-ventures/templates/apps/shared-bastion-config.hbs"
};

export const DICE_STEPS = ["d4", "d6", "d8", "d10", "d12"];

export const SETTINGS = {
  registry: "bastionRegistry",
  operations: "bastionOperations",
  backup: "bastionBackup",
  integrateBastion: "integrateBastion",
  postChatSummary: "postChatSummary",
  hideVentureHirelings: "hideVentureHirelings",
  debugLogging: "debugLogging",
  coveragePromptTimeoutSeconds: "coveragePromptTimeoutSeconds",
  rollPromptTimeoutSeconds: "rollPromptTimeoutSeconds",
  sharedBastion: "sharedBastion"
};
