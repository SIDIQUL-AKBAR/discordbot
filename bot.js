import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Events,
  Collection,
  REST,
  Routes,
  SlashCommandBuilder,
  ChannelType,
  OverwriteType,
  EmbedBuilder,
  Colors,
  AttachmentBuilder,
} from "discord.js";

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error("ERROR: DISCORD_TOKEN is not set in your .env file");
  process.exit(1);
}

// ─── Apply Logic ────────────────────────────────────────────────────────────

function resolveChannelType(type) {
  switch (type) {
    case "voice": return ChannelType.GuildVoice;
    case "forum": return ChannelType.GuildForum;
    case "stage": return ChannelType.GuildStageVoice;
    default:      return ChannelType.GuildText;
  }
}

async function applyServerTemplate(guild, template, options) {
  const result = {
    serverRenamed: false,
    channelsDeleted: 0,
    rolesDeleted: 0,
    categoriesCreated: [],
    channelsCreated: [],
    rolesCreated: [],
    errors: [],
  };

  if (options.renameServer && template.server_name) {
    try {
      await guild.setName(template.server_name);
      result.serverRenamed = true;
    } catch (err) {
      result.errors.push(`Failed to rename server: ${err.message}`);
    }
  }

  if (options.deleteChannels) {
    await guild.channels.fetch();
    for (const [, channel] of guild.channels.cache) {
      try {
        await channel.delete("Server template import — clearing old channels");
        result.channelsDeleted++;
      } catch (err) {
        result.errors.push(`Failed to delete channel "${channel.name}": ${err.message}`);
      }
    }
  }

  if (options.deleteRoles) {
    await guild.roles.fetch();
    for (const [, role] of guild.roles.cache) {
      if (role.managed || role.name === "@everyone") continue;
      try {
        await role.delete("Server template import — clearing old roles");
        result.rolesDeleted++;
      } catch (err) {
        result.errors.push(`Failed to delete role "${role.name}": ${err.message}`);
      }
    }
  }

  if (template.roles) {
    const allRoles = Object.values(template.roles)
      .filter(Array.isArray)
      .flat();

    await guild.roles.fetch();
    const existingRoleNames = new Set(guild.roles.cache.map((r) => r.name.toLowerCase()));

    for (const roleName of allRoles) {
      if (existingRoleNames.has(roleName.toLowerCase())) continue;
      try {
        await guild.roles.create({ name: roleName, reason: "Server template import" });
        result.rolesCreated.push(roleName);
        existingRoleNames.add(roleName.toLowerCase());
      } catch (err) {
        result.errors.push(`Failed to create role "${roleName}": ${err.message}`);
      }
    }
  }

  if (template.categories && template.categories.length > 0) {
    for (const cat of template.categories) {
      let categoryChannel;
      try {
        categoryChannel = await guild.channels.create({
          name: cat.name,
          type: ChannelType.GuildCategory,
          reason: "Server template import",
        });
        result.categoriesCreated.push(cat.name);
      } catch (err) {
        result.errors.push(`Failed to create category "${cat.name}": ${err.message}`);
        continue;
      }

      for (const ch of cat.channels) {
        try {
          await guild.channels.create({
            name: ch.name,
            type: resolveChannelType(ch.type),
            parent: categoryChannel.id,
            topic: ch.topic,
            reason: "Server template import",
          });
          result.channelsCreated.push(`${cat.name} / ${ch.name}`);
        } catch (err) {
          result.errors.push(`Failed to create channel "${ch.name}": ${err.message}`);
        }
      }
    }
  }

  return result;
}

// ─── Result Embed ────────────────────────────────────────────────────────────

function buildResultEmbed(result, template) {
  const embed = new EmbedBuilder()
    .setTitle("✅ Server Template Imported")
    .setColor(Colors.Green)
    .setTimestamp();

  const descLines = [];
  if (template.server_name) {
    descLines.push(result.serverRenamed
      ? `Server renamed to **${template.server_name}**`
      : `Server name kept (rename skipped)`);
  }
  if (result.channelsDeleted > 0) descLines.push(`🗑️ Deleted **${result.channelsDeleted}** old channels`);
  if (result.rolesDeleted > 0)    descLines.push(`🗑️ Deleted **${result.rolesDeleted}** old roles`);
  if (descLines.length > 0) embed.setDescription(descLines.join("\n"));

  if (result.categoriesCreated.length > 0) {
    embed.addFields({
      name: `📁 Categories Created (${result.categoriesCreated.length})`,
      value: result.categoriesCreated.map((c) => `• ${c}`).join("\n").slice(0, 1024),
    });
  }
  if (result.channelsCreated.length > 0) {
    const lines = result.channelsCreated.map((c) => `• ${c}`).join("\n");
    embed.addFields({
      name: `💬 Channels Created (${result.channelsCreated.length})`,
      value: lines.slice(0, 1024) + (lines.length > 1024 ? "\n…(truncated)" : ""),
    });
  }
  if (result.rolesCreated.length > 0) {
    embed.addFields({
      name: `🎭 Roles Created (${result.rolesCreated.length})`,
      value: result.rolesCreated.map((r) => `• ${r}`).join("\n").slice(0, 1024),
    });
  }
  if (result.errors.length > 0) {
    embed.addFields({
      name: `⚠️ Errors (${result.errors.length})`,
      value: result.errors.join("\n").slice(0, 1024),
    });
    embed.setColor(
      result.channelsCreated.length === 0 && result.rolesCreated.length === 0
        ? Colors.Red : Colors.Yellow,
    );
  }

  return embed;
}

// ─── Parse helper ────────────────────────────────────────────────────────────

function parseTemplate(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ─── Commands ────────────────────────────────────────────────────────────────

const commands = [
  new SlashCommandBuilder()
    .setName("import-server-file")
    .setDescription("Import a server template from an uploaded .json file")
    .addAttachmentOption((o) => o.setName("file").setDescription("Your .json template file").setRequired(true))
    .addBooleanOption((o) => o.setName("delete_channels").setDescription("Delete ALL existing channels first? (default: false)").setRequired(false))
    .addBooleanOption((o) => o.setName("delete_roles").setDescription("Delete ALL existing roles first? (default: false)").setRequired(false))
    .addBooleanOption((o) => o.setName("rename").setDescription("Rename server to match server_name in JSON? (default: false)").setRequired(false)),

  new SlashCommandBuilder()
    .setName("import-server")
    .setDescription("Import a server template from a pasted JSON string")
    .addStringOption((o) => o.setName("json").setDescription("The server template JSON").setRequired(true))
    .addBooleanOption((o) => o.setName("delete_channels").setDescription("Delete ALL existing channels first? (default: false)").setRequired(false))
    .addBooleanOption((o) => o.setName("delete_roles").setDescription("Delete ALL existing roles first? (default: false)").setRequired(false))
    .addBooleanOption((o) => o.setName("rename").setDescription("Rename server to match server_name in JSON? (default: false)").setRequired(false)),

  new SlashCommandBuilder()
    .setName("preview-server")
    .setDescription("Preview what a template would create — no changes made")
    .addAttachmentOption((o) => o.setName("file").setDescription("Your .json template file").setRequired(true)),
];

// ─── Handlers ────────────────────────────────────────────────────────────────

async function handleImportFile(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const guild = interaction.guild;
  const attachment = interaction.options.getAttachment("file", true);
  const deleteChannels = interaction.options.getBoolean("delete_channels") ?? false;
  const deleteRoles    = interaction.options.getBoolean("delete_roles")    ?? false;
  const rename         = interaction.options.getBoolean("rename")          ?? false;

  if (!attachment.name?.endsWith(".json")) {
    return interaction.editReply("❌ Please upload a `.json` file.");
  }

  let raw;
  try { raw = await (await fetch(attachment.url)).text(); }
  catch { return interaction.editReply("❌ Failed to download the attachment."); }

  const template = parseTemplate(raw);
  if (!template) return interaction.editReply("❌ Invalid JSON. Must be a server template object.");

  if (deleteChannels || deleteRoles) {
    await interaction.editReply(`⏳ Deleting old ${[deleteChannels && "channels", deleteRoles && "roles"].filter(Boolean).join(" and ")}…`);
  }

  const result = await applyServerTemplate(guild, template, { renameServer: rename, deleteChannels, deleteRoles });
  await interaction.editReply({ content: "", embeds: [buildResultEmbed(result, template)] });
}

async function handleImportJson(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const guild = interaction.guild;
  const raw            = interaction.options.getString("json", true);
  const deleteChannels = interaction.options.getBoolean("delete_channels") ?? false;
  const deleteRoles    = interaction.options.getBoolean("delete_roles")    ?? false;
  const rename         = interaction.options.getBoolean("rename")          ?? false;

  const template = parseTemplate(raw);
  if (!template) return interaction.editReply("❌ Invalid JSON. Must be a server template object.");

  if (deleteChannels || deleteRoles) {
    await interaction.editReply(`⏳ Deleting old ${[deleteChannels && "channels", deleteRoles && "roles"].filter(Boolean).join(" and ")}…`);
  }

  const result = await applyServerTemplate(guild, template, { renameServer: rename, deleteChannels, deleteRoles });
  await interaction.editReply({ content: "", embeds: [buildResultEmbed(result, template)] });
}

async function handlePreview(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const attachment = interaction.options.getAttachment("file", true);

  if (!attachment.name?.endsWith(".json")) {
    return interaction.editReply("❌ Please upload a `.json` file.");
  }

  let raw;
  try { raw = await (await fetch(attachment.url)).text(); }
  catch { return interaction.editReply("❌ Failed to download the attachment."); }

  const template = parseTemplate(raw);
  if (!template) return interaction.editReply("❌ Invalid JSON. Must be a server template object.");

  const lines = [];
  if (template.server_name) lines.push(`**Server name:** ${template.server_name}`);
  if (template.description)  lines.push(`**Description:** ${template.description}`);
  lines.push("");

  const totalChannels = template.categories?.reduce((n, c) => n + c.channels.length, 0) ?? 0;
  const totalRoles = template.roles
    ? Object.values(template.roles).filter(Array.isArray).flat().length : 0;

  lines.push(
    `📁 **${template.categories?.length ?? 0}** categories with **${totalChannels}** channels`,
    `🎭 **${totalRoles}** roles`,
  );

  if (template.categories?.length > 0) {
    lines.push("\n**Categories & Channels:**");
    for (const cat of template.categories) {
      lines.push(`\n> **${cat.name}**`);
      for (const ch of cat.channels) {
        lines.push(`> ${ch.type === "voice" ? "🔊" : "💬"} ${ch.name}`);
      }
    }
  }

  if (template.roles) {
    lines.push("\n**Roles:**");
    for (const [group, roleList] of Object.entries(template.roles)) {
      if (Array.isArray(roleList) && roleList.length > 0) {
        lines.push(`> **${group}:** ${roleList.join(", ")}`);
      }
    }
  }

  const content = lines.join("\n");
  if (content.length > 1900) {
    return interaction.editReply({
      content: "Preview too long — see attached file.",
      files: [new AttachmentBuilder(Buffer.from(content), { name: "preview.txt" })],
    });
  }
  await interaction.editReply(`📋 **Template Preview** (no changes made)\n\n${content}`);
}

// ─── Bot startup ─────────────────────────────────────────────────────────────

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const handlers = {
  "import-server-file": handleImportFile,
  "import-server":      handleImportJson,
  "preview-server":     handlePreview,
};

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`✅ Logged in as ${readyClient.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(token);
  try {
    await rest.put(Routes.applicationCommands(readyClient.user.id), {
      body: commands.map((c) => c.toJSON()),
    });
    console.log("✅ Slash commands registered globally");
  } catch (err) {
    console.error("❌ Failed to register slash commands:", err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const handler = handlers[interaction.commandName];
  if (!handler) return;

  try {
    await handler(interaction);
  } catch (err) {
    console.error(`Error in /${interaction.commandName}:`, err);
    const msg = "An error occurred. Please try again.";
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(msg).catch(() => {});
    } else {
      await interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
    }
  }
});

client.login(token);
