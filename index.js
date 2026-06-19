const express = require('express');
const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder
} = require('discord.js');
const { joinVoiceChannel, getVoiceConnection } = require('@discordjs/voice');
const { MongoClient } = require('mongodb');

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
const MONGO_URI = process.env.MONGO_URI;

if (!TOKEN || TOKEN.includes('PON_AQUI')) {
  console.error('Falta TOKEN en las variables de entorno.');
  process.exit(1);
}
if (!MONGO_URI) {
  console.error('Falta MONGO_URI en Render Environment.');
  process.exit(1);
}

let mongo;
let usersCol;
let metaCol;
let puedeSalir = false;
let lastTopMessageId = null;

function levelFromXp(xp) {
  return Math.min(MAX_LEVEL, Math.floor(xp / XP_PER_LEVEL) + 1);
}

function levelRoleName(level) {
  return `LvL${level}`;
}

function isAdmin(member) {
  return ADMIN_ROLE_IDS.some(id => member.roles.cache.has(id));
}

async function connectMongo() {
  mongo = new MongoClient(MONGO_URI);
  await mongo.connect();

  const db = mongo.db('antidote_exp');
  usersCol = db.collection('voice_levels');
  metaCol = db.collection('bot_meta');

  await usersCol.createIndex({ xp: -1 });
  const meta = await metaCol.findOne({ _id: 'settings' });
  if (meta?.lastTopMessageId) lastTopMessageId = meta.lastTopMessageId;

  console.log('✅ MongoDB conectado. Los niveles se guardan permanente.');
}

async function getUser(userId) {
  let u = await usersCol.findOne({ _id: userId });
  if (!u) {
    u = { _id: userId, xp: 0, nivel: 1, minutos: 0 };
    await usersCol.insertOne(u);
  }
  return u;
}

async function saveUser(userId, patch) {
  await usersCol.updateOne(
    { _id: userId },
    { $set: patch },
    { upsert: true }
  );
}

async function saveTopMessageId(id) {
  lastTopMessageId = id;
  await metaCol.updateOne(
    { _id: 'settings' },
    { $set: { lastTopMessageId: id } },
    { upsert: true }
  );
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

async function ensureRoleForLevel(member, level) {
  try {
    const guild = member.guild;
    const safeLevel = Math.min(MAX_LEVEL, Math.max(1, level));

    // NO crea roles. Usa los roles ya creados: LvL1, LvL2, ... LvL100.
    // NO quita roles anteriores. Si llega a LvL10, mantiene LvL1-LvL10.
    for (let i = 1; i <= safeLevel; i++) {
      const roleName = levelRoleName(i);
      const role = guild.roles.cache.find(r => r.name === roleName);

      if (!role) {
        console.log(`No existe el rol ${roleName}. Crealo en Discord con ese nombre exacto.`);
        continue;
      }

      if (!member.roles.cache.has(role.id)) {
        await member.roles.add(role, 'Nivel de VC automatico');
        await new Promise(resolve => setTimeout(resolve, 350));
      }
    }
  } catch (e) {
    console.log('No pude dar rol:', e.message);
  }
}

async function addXp(member, minutes) {
  if (!member || member.user.bot) return;

  const u = await getUser(member.id);
  const oldLevel = u.nivel || 1;

  const newMinutes = (u.minutos || 0) + minutes;
  const newXp = (u.xp || 0) + minutes * XP_PER_MINUTE;
  const newLevel = levelFromXp(newXp);

  await saveUser(member.id, {
    xp: newXp,
    nivel: newLevel,
    minutos: newMinutes,
    updatedAt: new Date()
  });

  await ensureRoleForLevel(member, newLevel);

  if (newLevel > oldLevel) {
    await logMessage(`🔥 ${member} subio a **${levelRoleName(newLevel)}** por estar activo en VC.`);
  }
}

async function topList(limit = 10) {
  return await usersCol.find({}).sort({ xp: -1 }).limit(limit).toArray();
}

async function updateTopChannel() {
  try {
    const ch = await client.channels.fetch(TOP_CHANNEL_ID);
    if (!ch) return;

    const top = await topList(10);
    const desc = top.length
      ? top.map((u, i) => `**${i + 1}.** <@${u._id}> — **${levelRoleName(u.nivel || 1)}** | ${u.xp || 0} XP | ${u.minutos || 0} min`).join('\n')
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
    await saveTopMessageId(msg.id);
  } catch (e) {
    console.log('No pude actualizar top:', e.message);
  }
}

async function tickVoiceXp() {
  const guild = client.guilds.cache.get(GUILD_ID);
  const vc = guild?.channels.cache.get(VOICE_CHANNEL_ID);
  if (!vc) return;

  for (const member of vc.members.values()) {
    await addXp(member, 1);
  }
}

client.once('ready', async () => {
  console.log(`✅ ${client.user.tag} prendido.`);
  joinMainVoice();
  await logMessage(`✅ **${BOT_NAME}** prendido y conectado al voice.`);
  await updateTopChannel();

  setInterval(tickVoiceXp, 60 * 1000);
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
    const u = await getUser(target.id);
    return interaction.reply(`🏆 **${target.username}**\nNivel: **${levelRoleName(u.nivel || 1)}**\nXP: **${u.xp || 0}**\nTiempo en VC: **${u.minutos || 0} minutos**`);
  }

  if (interaction.commandName === 'topvc') {
    const top = await topList(10);
    const text = top.length
      ? top.map((u, i) => `**${i + 1}.** <@${u._id}> — **${levelRoleName(u.nivel || 1)}** | ${u.xp || 0} XP | ${u.minutos || 0} min`).join('\n')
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

  if (interaction.commandName === 'resetnivel') {
    if (!isAdmin(interaction.member)) {
      return interaction.reply({ content: '❌ No tienes permiso.', ephemeral: true });
    }
    const target = interaction.options.getUser('usuario');
    await saveUser(target.id, { xp: 0, nivel: 1, minutos: 0, updatedAt: new Date() });

    try {
      const member = await interaction.guild.members.fetch(target.id);
      await ensureRoleForLevel(member, 1);
    } catch {}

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
  new SlashCommandBuilder()
    .setName('resetnivel')
    .setDescription('Resetear nivel de un usuario')
    .addUserOption(o => o.setName('usuario').setDescription('Usuario').setRequired(true))
].map(c => c.toJSON());

async function startBot() {
  await connectMongo();

  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });

  await client.login(TOKEN);
}

startBot().catch(err => {
  console.error('Error prendiendo el bot:', err);
  process.exit(1);
});

const app = express();
app.get('/', (req, res) => res.send(`${BOT_NAME} online con MongoDB ✅`));
app.get('/health', (req, res) => res.json({ ok: true, bot: BOT_NAME, time: new Date().toISOString() }));
app.listen(process.env.PORT || 3000, () => console.log('Web prendida para Render / UptimeRobot.'));
