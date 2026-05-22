require('dotenv').config();
const fs = require('fs');
const {
    Client, GatewayIntentBits, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    ChannelType, PermissionFlagsBits, EmbedBuilder, ModalBuilder,
    TextInputBuilder, TextInputStyle, REST, Routes, SlashCommandBuilder,
    StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} = require('discord.js');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers
    ]
});

const CONFIG = {
    TOKEN: process.env.BOT_TOKEN,
    TICKET_CATEGORY_ID:     '1505967892691423252',
    ARCHIVE_CATEGORY_ID:    '1505967893719027782',
    ESCALATE_CATEGORY_ID:   '1505967893719027782',
    TEAM_STAFF_ROLE_ID:     '1505967799586001017',
    SENIOR_SUPPORT_ROLE_ID: '1505967786458087656',
    EMBED_COLOR: '#2b2d31',
    COUNTER_FILE: './ticket_counter.json'
};

// --- TICKET ID COUNTER ---
function getNextTicketId() {
    let data = { count: 0 };
    if (fs.existsSync(CONFIG.COUNTER_FILE)) {
        data = JSON.parse(fs.readFileSync(CONFIG.COUNTER_FILE, 'utf8'));
    }
    data.count += 1;
    fs.writeFileSync(CONFIG.COUNTER_FILE, JSON.stringify(data));
    return data.count;
}

const isTeamStaff  = m => m.roles.cache.has(CONFIG.TEAM_STAFF_ROLE_ID) || m.roles.cache.has(CONFIG.SENIOR_SUPPORT_ROLE_ID);
const isSenior     = m => m.roles.cache.has(CONFIG.SENIOR_SUPPORT_ROLE_ID);
const isTicketCh   = ch => ch.parentId === CONFIG.TICKET_CATEGORY_ID || ch.parentId === CONFIG.ARCHIVE_CATEGORY_ID || ch.parentId === CONFIG.ESCALATE_CATEGORY_ID;
const isArchivedCh = ch => ch.parentId === CONFIG.ARCHIVE_CATEGORY_ID || ch.parentId === CONFIG.ESCALATE_CATEGORY_ID;

function hasOpenTicket(guild, userId) {
    return guild.channels.cache.some(ch =>
        ch.topic && ch.topic.startsWith(`ticket-owner:${userId}`) &&
        (ch.parentId === CONFIG.TICKET_CATEGORY_ID || ch.parentId === CONFIG.ESCALATE_CATEGORY_ID)
    );
}

// كم Staff متاح دلوقتي
function countOnlineStaff(guild) {
    const role = guild.roles.cache.get(CONFIG.TEAM_STAFF_ROLE_ID);
    if (!role) return 0;
    return role.members.filter(m => m.presence?.status && m.presence.status !== 'offline').size;
}

const TICKET_TYPES = [
    { label: 'Punishment',  value: 'punishment',  description: 'Issues related to bans or mutes',  emoji: '🔨' },
    { label: 'Restoration', value: 'restoration', description: 'Compensation requests',            emoji: '🔄' },
    { label: 'Bug',         value: 'bug',         description: 'Report a bug or technical issue',  emoji: '🐛' },
    { label: 'Report',      value: 'report',      description: 'Report a player or staff',         emoji: '🚨' },
    { label: 'Store',       value: 'store',       description: 'Store or purchase issues',         emoji: '🛒' },
    { label: 'Reward',      value: 'reward',      description: 'Reward related requests',          emoji: '🏆' },
    { label: 'Other',       value: 'other',       description: 'Other issues',                     emoji: '❓' }
];

client.once('ready', async () => {
    console.log(`[ BOT ] Logged in as ${client.user.tag}`);

    const commands = [
        new SlashCommandBuilder()
            .setName('ticket')
            .setDescription('Ticket management')
            .addSubcommand(s => s.setName('claim').setDescription('Claim this ticket'))
            .addSubcommand(s => s.setName('close').setDescription('Close and archive this ticket'))
            .addSubcommand(s => s.setName('move').setDescription('Escalate ticket to Senior Support')),

        new SlashCommandBuilder()
            .setName('setup-ticket')
            .setDescription('Send the ticket creation message')
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    ];

    const rest = new REST({ version: '10' }).setToken(CONFIG.TOKEN);
    try {
        await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
        console.log('✅ Slash Commands Registered');
    } catch (err) {
        console.error('❌ Slash Command Error:', err);
    }
});

client.on('interactionCreate', async interaction => {
    try {

        // --------------------------------------------------------
        // [1] SLASH COMMANDS
        // --------------------------------------------------------
        if (interaction.isChatInputCommand()) {

            if (interaction.commandName === 'setup-ticket') {
                const embed = new EmbedBuilder()
                    .setTitle('🎟️ Support Ticket')
                    .setDescription('To open a support ticket, click the button below and select the category that matches your issue.')
                    .setColor(CONFIG.EMBED_COLOR);

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId('btn_open_ticket')
                        .setLabel('Open Ticket')
                        .setEmoji('📩')
                        .setStyle(ButtonStyle.Primary)
                );

                await interaction.reply({ content: 'Setup message sent!', ephemeral: true });
                return interaction.channel.send({ embeds: [embed], components: [row] });
            }

            if (interaction.commandName === 'ticket') {
                const sub = interaction.options.getSubcommand();

                if (!isTicketCh(interaction.channel)) {
                    return interaction.reply({ content: '❌ This command only works inside ticket channels.', ephemeral: true });
                }

                if (sub === 'claim') {
                    if (!isTeamStaff(interaction.member)) {
                        return interaction.reply({ content: '❌ Staff only.', ephemeral: true });
                    }
                    if (interaction.channel.parentId === CONFIG.ESCALATE_CATEGORY_ID && !isSenior(interaction.member)) {
                        return interaction.reply({ content: '❌ Only Senior Support can claim escalated tickets.', ephemeral: true });
                    }
                    if (interaction.channel.parentId === CONFIG.ESCALATE_CATEGORY_ID && isSenior(interaction.member)) {
                        await interaction.channel.permissionOverwrites.edit(CONFIG.SENIOR_SUPPORT_ROLE_ID, {
                            ViewChannel: true, SendMessages: true
                        });
                        return interaction.reply({ content: `✅ Ticket claimed by <@${interaction.user.id}>. Senior Support can now reply.` });
                    }
                    return interaction.reply({ content: `🛠️ Ticket claimed by <@${interaction.user.id}>.` });
                }

                if (sub === 'close') {
                    if (!isSenior(interaction.member)) {
                        return interaction.reply({ content: '❌ Only Senior Support can close tickets.', ephemeral: true });
                    }
                    await interaction.reply({ content: '🔒 Closing ticket...' });
                    await interaction.channel.setParent(CONFIG.ARCHIVE_CATEGORY_ID, { lockPermissions: false });
                    await interaction.channel.permissionOverwrites.set([
                        { id: interaction.guild.id,                deny: [PermissionFlagsBits.ViewChannel] },
                        { id: CONFIG.TEAM_STAFF_ROLE_ID,           deny: [PermissionFlagsBits.ViewChannel] },
                        { id: CONFIG.SENIOR_SUPPORT_ROLE_ID,       allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.SendMessages] }
                    ]);

                    const closedEmbed = new EmbedBuilder()
                        .setColor('#ed4245')
                        .setDescription(`**Ticket Closed by:** <@${interaction.user.id}>`);

                    const actionRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId('btn_delete').setLabel('Delete').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
                        new ButtonBuilder().setCustomId('btn_add_point').setLabel('Add Point').setEmoji('👍').setStyle(ButtonStyle.Success),
                        new ButtonBuilder().setCustomId('btn_add_alert').setLabel('Add Alerts').setEmoji('⚠️').setStyle(ButtonStyle.Primary)
                    );

                    return interaction.followUp({ embeds: [closedEmbed], components: [actionRow] });
                }

                if (sub === 'move') {
                    if (!isTeamStaff(interaction.member)) {
                        return interaction.reply({ content: '❌ Staff only.', ephemeral: true });
                    }
                    if (isArchivedCh(interaction.channel)) {
                        return interaction.reply({ content: '❌ This ticket is already escalated.', ephemeral: true });
                    }

                    const select = new StringSelectMenuBuilder()
                        .setCustomId('select_move_reason')
                        .setPlaceholder('Select escalation reason...')
                        .addOptions(
                            TICKET_TYPES.map(t =>
                                new StringSelectMenuOptionBuilder()
                                    .setLabel(t.label).setValue(t.value)
                                    .setDescription(t.description).setEmoji(t.emoji)
                            )
                        );

                    return interaction.reply({
                        content: 'Select the escalation category:',
                        components: [new ActionRowBuilder().addComponents(select)],
                        ephemeral: true
                    });
                }
            }
        }

        // --------------------------------------------------------
        // [2] BUTTON: Open ticket
        // --------------------------------------------------------
        if (interaction.isButton() && (interaction.customId === 'btn_open_ticket' || interaction.customId === 'btn_tech_support')) {
            if (hasOpenTicket(interaction.guild, interaction.user.id)) {
                return interaction.reply({ content: '⚠️ You already have an open ticket! Close it first.', ephemeral: true });
            }

            const select = new StringSelectMenuBuilder()
                .setCustomId('select_ticket_type')
                .setPlaceholder('Choose ticket type...')
                .addOptions(
                    TICKET_TYPES.map(t =>
                        new StringSelectMenuOptionBuilder()
                            .setLabel(t.label).setValue(t.value)
                            .setDescription(t.description).setEmoji(t.emoji)
                    )
                );

            return interaction.reply({
                content: 'Please select your ticket category:',
                components: [new ActionRowBuilder().addComponents(select)],
                ephemeral: true
            });
        }

        // --------------------------------------------------------
        // [3] SELECT MENU: Ticket type → modal
        // --------------------------------------------------------
        if (interaction.isStringSelectMenu() && interaction.customId === 'select_ticket_type') {
            const chosenType = interaction.values[0];
            const typeInfo   = TICKET_TYPES.find(t => t.value === chosenType);

            const modal = new ModalBuilder()
                .setCustomId(`modal_ticket_${chosenType}`)
                .setTitle(`${typeInfo.emoji} ${typeInfo.label} Ticket`);

            modal.addComponents(
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('i_ign').setLabel('IGN (In-Game Name)').setStyle(TextInputStyle.Short).setRequired(true)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('i_gm').setLabel('Gamemode').setStyle(TextInputStyle.Short).setRequired(true)
                ),
                new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId('i_dt').setLabel('Details').setStyle(TextInputStyle.Paragraph).setRequired(true)
                )
            );

            return interaction.showModal(modal);
        }

        // --------------------------------------------------------
        // [4] MODAL SUBMIT: Create ticket channel
        // --------------------------------------------------------
        if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_ticket_')) {
            await interaction.deferReply({ ephemeral: true });

            if (hasOpenTicket(interaction.guild, interaction.user.id)) {
                return interaction.editReply({ content: '⚠️ You already have an open ticket!' });
            }

            const chosenType = interaction.customId.replace('modal_ticket_', '');
            const typeInfo   = TICKET_TYPES.find(t => t.value === chosenType);
            const ticketId   = getNextTicketId();
            const openedAt   = Date.now();

            let channel;
            try {
                channel = await interaction.guild.channels.create({
                    name: `ticket-${interaction.user.username}`,
                    type: ChannelType.GuildText,
                    parent: CONFIG.TICKET_CATEGORY_ID,
                    topic: `ticket-owner:${interaction.user.id}|id:${ticketId}|opened:${openedAt}`,
                    permissionOverwrites: [
                        { id: interaction.guild.roles.everyone.id,  deny:  [PermissionFlagsBits.ViewChannel] },
                        { id: interaction.user.id,                  allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles] },
                        { id: CONFIG.TEAM_STAFF_ROLE_ID,            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
                        { id: CONFIG.SENIOR_SUPPORT_ROLE_ID,        allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.SendMessages] }
                    ]
                });
            } catch (err) {
                console.error('Channel creation failed:', err);
                return interaction.editReply({ content: '❌ Failed to create ticket. Check bot permissions.' });
            }

            const ign      = interaction.fields.getTextInputValue('i_ign');
            const gamemode = interaction.fields.getTextInputValue('i_gm');
            const details  = interaction.fields.getTextInputValue('i_dt');

            // Staff متاحين
            const staffRole   = interaction.guild.roles.cache.get(CONFIG.TEAM_STAFF_ROLE_ID);
            const onlineStaff = staffRole
                ? staffRole.members.filter(m => m.presence?.status && m.presence.status !== 'offline').size
                : 0;

            const embed = new EmbedBuilder()
                .setColor(CONFIG.EMBED_COLOR)
                .setTitle(`🎟️ Support Ticket - ${interaction.guild.name}`)
                .setDescription(
                    `Hello <@${interaction.user.id}> 👋, Here's your support ticket.\n\n` +
                    `• Our <@&${CONFIG.TEAM_STAFF_ROLE_ID}> will assist you as soon as they are available. ` +
                    `Please note that they may currently be helping other users. We appreciate your patience. ` +
                    `If you do not receive a response within \`6 hours\`, you may kindly tag a staff member for assistance.`
                )
                .addFields(
                    { name: '🖥️ IGN (In-Game Name):', value: `${ign} **(${gamemode})**`, inline: false },
                    { name: `📝 Details: (Ticket ID: #${ticketId})`, value: `\`\`\`${details}\`\`\``, inline: false },
                    { name: '🎮 Support Staff Available:', value: `${onlineStaff}`, inline: false },
                    { name: '👤 Ticket Owner:', value: `<@${interaction.user.id}> (${interaction.user.id})`, inline: false },
                    { name: '🕐 Time Since Ticket Opened:', value: `<t:${Math.floor(openedAt / 1000)}:R>`, inline: false }
                )
                .setThumbnail(interaction.guild.iconURL({ dynamic: true }))
                .setTimestamp();

            await channel.send({ content: `<@&${CONFIG.TEAM_STAFF_ROLE_ID}>`, embeds: [embed] });
            await interaction.editReply({ content: `✅ Ticket created: <#${channel.id}>` });
        }

        // --------------------------------------------------------
        // [5] SELECT MENU: Escalate reason
        // --------------------------------------------------------
        if (interaction.isStringSelectMenu() && interaction.customId === 'select_move_reason') {
            const reason   = interaction.values[0];
            const typeInfo = TICKET_TYPES.find(t => t.value === reason);

            await interaction.update({ content: '⏳ Escalating...', components: [] });

            await interaction.channel.setParent(CONFIG.ESCALATE_CATEGORY_ID, { lockPermissions: false });
            await interaction.channel.permissionOverwrites.set([
                { id: interaction.guild.id,               deny:  [PermissionFlagsBits.ViewChannel] },
                { id: CONFIG.TEAM_STAFF_ROLE_ID,          deny:  [PermissionFlagsBits.ViewChannel] },
                { id: CONFIG.SENIOR_SUPPORT_ROLE_ID,      allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.SendMessages] }
            ]);

            const originalUser = interaction.channel.permissionOverwrites.cache.find(
                ow => ow.type === 1 &&
                      ow.id !== CONFIG.TEAM_STAFF_ROLE_ID &&
                      ow.id !== CONFIG.SENIOR_SUPPORT_ROLE_ID &&
                      ow.id !== interaction.guild.id
            );
            if (originalUser) {
                await interaction.channel.permissionOverwrites.edit(originalUser.id, {
                    ViewChannel: true, SendMessages: true, AttachFiles: true
                });
            }

            const escalateEmbed = new EmbedBuilder()
                .setColor('#faa61a')
                .setTitle(`📤 Ticket Escalated — ${typeInfo.emoji} ${typeInfo.label}`)
                .setDescription(`Escalated by <@${interaction.user.id}>\nAwaiting Senior Support to use \`/ticket claim\`.`)
                .setTimestamp();

            await interaction.channel.send({
                content: `<@&${CONFIG.SENIOR_SUPPORT_ROLE_ID}>`,
                embeds: [escalateEmbed]
            });
        }

        // --------------------------------------------------------
        // [6] POST-CLOSE BUTTONS — Senior only
        // --------------------------------------------------------
        if (interaction.isButton()) {
            if (interaction.customId === 'btn_delete') {
                if (!isSenior(interaction.member)) return interaction.reply({ content: '❌ Senior Support only.', ephemeral: true });
                await interaction.reply({ content: '🗑️ Deleting channel in 5 seconds...' });
                setTimeout(() => interaction.channel.delete().catch(console.error), 5000);
            }

            if (interaction.customId === 'btn_add_point') {
                if (!isSenior(interaction.member)) return interaction.reply({ content: '❌ Senior Support only.', ephemeral: true });
                return interaction.reply({ content: `👍 Point added.` });
            }

            if (interaction.customId === 'btn_add_alert') {
                if (!isSenior(interaction.member)) return interaction.reply({ content: '❌ Senior Support only.', ephemeral: true });
                return interaction.reply({ content: `⚠️ Alert added.` });
            }
        }

    } catch (err) {
        console.error('Interaction error:', err);
        try {
            const msg = { content: '❌ An unexpected error occurred.', ephemeral: true };
            if (interaction.deferred) await interaction.editReply(msg);
            else if (!interaction.replied) await interaction.reply(msg);
        } catch (_) {}
    }
});

client.login(CONFIG.TOKEN);