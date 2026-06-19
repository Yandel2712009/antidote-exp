const fs = require('fs');
const express = require('express');
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder,
  AttachmentBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { joinVoiceChannel, getVoiceConnection } = require('@discordjs/voice');

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID || '1499976204311204001';
const GUILD_ID = process.env.GUILD_ID || '1345451342566522980';
const VOICE_CHANNEL_ID = process.env.VOICE_CHANNEL_ID || '1517376876656464015';
const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID || '1517377181607657512';
const TOP_CHANNEL_ID = process.env.TOP_CHANNEL_ID || '1517377385119617074';
const BOT_NAME = process.env.BOT_NAME || 'ANTIDOTE EXP';
const ADMIN_ROLE_IDS = (process.env.ADMIN_ROLE_IDS || '1383277737925410977,1490302845793341601').split(',').map(x => x.trim()).filter(Boolean);

const XP_PER_MINUTE = Number(process.env.XP_PER_MINUTE || 1);
const XP_PER_LEVEL = Number(process.env.XP_PER_LEVEL || 60);
const MAX_LEVEL = Number(process.env.MAX_LEVEL || 100);
const DATA_FILE = './niveles.json';

if (!TOKEN || TOKEN.includes('PON_AQUI')) {
  console.error('Falta TOKEN en las variables de entorno.');
  process.exit(1);
}

let data = fs.existsSync(DATA_FILE) ? JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) : {};
let puedeSalir = false;
let lastTopMessageId = null;

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function userData(userId) {
  if (!data[userId]) data[userId] = { xp: 0, nivel: 1, minutos: 0 };
  return data[userId];
}

function levelFromXp(xp) {
  return Math.min(MAX_LEVEL, Math.floor(xp / XP_PER_LEVEL) + 1);
}

function levelRoleName(level) {
  return `LvL${level}`;
}

function isAdmin(member) {
  return ADMIN_ROLE_IDS.some(id => member.roles.cache.has(id));
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMembers
  ]
});

function joinMainVoice() {
  const guild = client.guilds.cache.get(GUILD_ID);
  if (!guild) return console.log('No encontre el server.');

  const channel = guild.channels.cache.get(VOICE_CHANNEL_ID);
  if (!channel) return console.log('No encontre el canal de voz.');

  joinVoiceChannel({
    channelId: VOICE_CHANNEL_ID,
    guildId: GUILD_ID,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
    selfMute: true
  });

  console.log(`${BOT_NAME} conectado al VC.`);
}

async function logMessage(text) {
  try {
    const ch = await client.channels.fetch(LOG_CHANNEL_ID);
    if (ch) await ch.send(text);
  } catch (e) {
    console.log('No pude mandar log:', e.message);
  }
}

async function ensureAllLevelRoles(guild) {
  console.log(`Verificando/creando roles LvL1 hasta LvL${MAX_LEVEL}...`);

  for (let i = 1; i <= MAX_LEVEL; i++) {
    const roleName = levelRoleName(i);
    let role = guild.roles.cache.find(r => r.name === roleName);

    if (!role) {
      try {
        role = await guild.roles.create({
          name: roleName,
          reason: `${BOT_NAME} creando roles automaticos de niveles VC`
        });
        console.log(`Rol creado: ${roleName}`);
        await new Promise(resolve => setTimeout(resolve, 700));
      } catch (e) {
        console.log(`No pude crear ${roleName}:`, e.message);
      }
    }
  }

  console.log('Roles de niveles verificados.');
}

async function ensureRoleForLevel(member, level) {
  try {
    const guild = member.guild;
    const safeLevel = Math.min(MAX_LEVEL, Math.max(1, level));
    const roleName = levelRoleName(safeLevel);
    let role = guild.roles.cache.find(r => r.name === roleName);

    if (!role) {
      role = await guild.roles.create({
        name: roleName,
        reason: `${BOT_NAME} rol automatico por nivel de VC`
      });
    }

    const levelRoles = guild.roles.cache.filter(r => /^LvL\d+$/.test(r.name));
    const oldRoles = member.roles.cache.filter(r => /^LvL\d+$/.test(r.name) && r.id !== role.id);

    if (oldRoles.size > 0) {
      await member.roles.remove(oldRoles, 'Actualizando rol de nivel VC');
    }

    if (!member.roles.cache.has(role.id)) {
      await member.roles.add(role, 'Nivel de VC automatico');
    }
  } catch (e) {
    console.log('No pude dar rol:', e.message);
  }
}

async function addXp(member, minutes) {
  if (!member || member.user.bot) return;

  const u = userData(member.id);
  const oldLevel = u.nivel;

  u.minutos += minutes;
  u.xp += minutes * XP_PER_MINUTE;
  u.nivel = levelFromXp(u.xp);

  if (u.nivel > oldLevel) {
    await ensureRoleForLevel(member, u.nivel);
    await logMessage(`🔥 ${member} subio a **${levelRoleName(u.nivel)}** por estar activo en VC.`);
  }

  saveData();
}

function topList(limit = 10) {
  return Object.entries(data)
    .sort((a, b) => b[1].xp - a[1].xp)
    .slice(0, limit);
}

async function updateTopChannel() {
  try {
    const ch = await client.channels.fetch(TOP_CHANNEL_ID);
    if (!ch) return;

    const top = topList(10);
    const desc = top.length
      ? top.map(([id, u], i) => `**${i + 1}.** <@${id}> — **${levelRoleName(u.nivel)}** | ${u.xp} XP | ${u.minutos} min`).join('\n')
      : 'Todavia no hay usuarios con XP en voice.';

    const embed = new EmbedBuilder()
      .setTitle('🏆 TOP VOICE — ANTIDOTE EXP')
      .setDescription(desc)
      .setFooter({ text: 'Se actualiza automatico cada 5 minutos' })
      .setTimestamp();

    if (lastTopMessageId) {
      try {
        const msg = await ch.messages.fetch(lastTopMessageId);
        await msg.edit({ embeds: [embed] });
        return;
      } catch {}
    }

    const msg = await ch.send({ embeds: [embed] });
    lastTopMessageId = msg.id;
  } catch (e) {
    console.log('No pude actualizar top:', e.message);
  }
}

client.once('ready', async () => {
  console.log(`✅ ${client.user.tag} prendido.`);
  const guild = client.guilds.cache.get(GUILD_ID);
  if (guild) await ensureAllLevelRoles(guild);

  joinMainVoice();
  await logMessage(`✅ **${BOT_NAME}** prendido y conectado al voice.`);
  await updateTopChannel();

  setInterval(async () => {
    const guild = client.guilds.cache.get(GUILD_ID);
    const vc = guild?.channels.cache.get(VOICE_CHANNEL_ID);
    if (!vc) return;

    for (const member of vc.members.values()) {
      await addXp(member, 1);
    }
  }, 60 * 1000);

  setInterval(updateTopChannel, 5 * 60 * 1000);
});

client.on('voiceStateUpdate', (oldState, newState) => {
  if (oldState.member?.id === client.user.id && !newState.channelId && !puedeSalir) {
    setTimeout(joinMainVoice, 3000);
  }
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'nivel') {
    const target = interaction.options.getUser('usuario') || interaction.user;
    const u = userData(target.id);
    return interaction.reply(`🏆 **${target.username}**\nNivel: **${levelRoleName(u.nivel)}**\nXP: **${u.xp}**\nTiempo en VC: **${u.minutos} minutos**`);
  }

  if (interaction.commandName === 'topvc') {
    const top = topList(10);
    const text = top.length
      ? top.map(([id, u], i) => `**${i + 1}.** <@${id}> — **${levelRoleName(u.nivel)}** | ${u.xp} XP | ${u.minutos} min`).join('\n')
      : 'Todavia no hay top.';
    return interaction.reply(text);
  }

  if (interaction.commandName === 'sacarbot') {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: '❌ No tienes permiso para sacar el bot.', ephemeral: true });
    }
    puedeSalir = true;
    const connection = getVoiceConnection(GUILD_ID);
    if (connection) connection.destroy();
    return interaction.reply('✅ Bot sacado del voice. Usa `/meterbot` para meterlo otra vez.');
  }

  if (interaction.commandName === 'meterbot') {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: '❌ No tienes permiso para meter el bot.', ephemeral: true });
    }
    puedeSalir = false;
    joinMainVoice();
    return interaction.reply('✅ Bot metido otra vez al voice.');
  }

  if (interaction.commandName === 'crearroles') {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: '❌ No tienes permiso.', ephemeral: true });
    }

    await interaction.reply('⏳ Creando/verificando roles LvL1 hasta LvL100...');
    await ensureAllLevelRoles(interaction.guild);
    return interaction.followUp('✅ Roles LvL1 hasta LvL100 listos.');
  }

  if (interaction.commandName === 'resetnivel') {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: '❌ No tienes permiso.', ephemeral: true });
    }
    const target = interaction.options.getUser('usuario');
    data[target.id] = { xp: 0, nivel: 1, minutos: 0 };
    saveData();
    return interaction.reply(`✅ Nivel reiniciado para ${target}.`);
  }
});

const commands = [
  new SlashCommandBuilder()
    .setName('nivel')
    .setDescription('Ver nivel de voice')
    .addUserOption(o => o.setName('usuario').setDescription('Usuario')),
  new SlashCommandBuilder().setName('topvc').setDescription('Ver top de voice'),
  new SlashCommandBuilder().setName('sacarbot').setDescription('Sacar el bot del VC'),
  new SlashCommandBuilder().setName('meterbot').setDescription('Meter el bot al VC'),
  new SlashCommandBuilder().setName('crearroles').setDescription('Crear/verificar roles LvL1 hasta LvL100'),
  new SlashCommandBuilder()
    .setName('resetnivel')
    .setDescription('Resetear nivel de un usuario')
    .addUserOption(o => o.setName('usuario').setDescription('Usuario').setRequired(true))
].map(c => c.toJSON());

(async () => {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  client.login(TOKEN);
})();

const app = express();
app.get('/', (req, res) => res.send(`${BOT_NAME} online`));
app.listen(process.env.PORT || 3000, () => console.log('Web prendida para Render.'));
