#define _POSIX_C_SOURCE 200809L

#include "mango_steam.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef struct {
    int32_t cb_id;
    int32_t reason;
    char lobby[64];
    char friend_id[64];
} MangoCallbackEvent;

typedef struct {
    uint32_t handle;
    int32_t active;
    char identity[64];
} MangoAuthTicket;

typedef struct {
    int32_t used;
    char name[96];
    uint8_t data[MANGO_STEAM_MAX_CLOUD_DATA];
    size_t len;
} MangoCloudFile;

typedef struct {
    int32_t used;
    char key[48];
    char val[256];
} MangoKvPair;

typedef struct {
    int32_t used;
    char key[48];
    char val[MANGO_STEAM_MAX_SHARE_CODE + 1u];
} MangoLobbyKvPair;

typedef struct {
    int32_t used;
    uint64_t id;
    int32_t joined;
    int32_t max_members;
    MangoLobbyKvPair data[MANGO_STEAM_MAX_LOBBY_KEYS];
} MangoLobby;

typedef struct {
    int32_t used;
    uint64_t id;
    char title[128];
    char tags[160];
    int32_t visibility;
    int32_t subscribed;
    int32_t votes_up;
    uint8_t content[MANGO_STEAM_MAX_WORKSHOP_MEM_CONTENT];
    size_t content_len;
    uint64_t updated_seq;
} MangoWorkshopItem;

static const char *const kCanonicalStats[11] = {
    "stages_cleared",
    "stages_saved",
    "workshop_published",
    "coins_collected",
    "wonder_coins_collected",
    "enemies_stomped",
    "no_damage_clears",
    "s_rank_clears",
    "keys_collected",
    "p_switches_triggered",
    "packs_created",
};

static const char *const kCanonicalAchievements[20] = {
    "ach_first_clear",
    "ach_s_rank",
    "ach_no_damage",
    "ach_speedrun_par",
    "ach_all_wonder_coins",
    "ach_wonder_seed",
    "ach_key_master",
    "ach_pswitch_pro",
    "ach_stomp_combo_25",
    "ach_seven_worlds",
    "ach_thirty_five_master",
    "ach_celestial_finale",
    "ach_first_save",
    "ach_verified_creator",
    "ach_workshop_publisher",
    "ach_workshop_remixer",
    "ach_pack_architect",
    "ach_grand_pack_20",
    "ach_atmosphere_artist",
    "ach_trigger_engineer",
};

static const char *const kRichPresenceKeys[9] = {
    "status",
    "steam_display",
    "connect",
    "biome",
    "biome_name",
    "phase",
    "phase_code",
    "stage_name",
    "streak",
};

static int32_t g_initialized = 0;
static int32_t g_online = 0;
static uint32_t g_app_id = 0u;
static int32_t g_input_init = 0;
static int32_t g_is_steam_deck = 0;
static int32_t g_cloud_acct = 0;
static int32_t g_cloud_app = 0;
static int32_t g_cloud_fail_write = 0;
static int32_t g_cloud_fail_read = 0;
static int32_t g_overlay_last_target = -1;
static int32_t g_last_osk_max_chars = 0;
static int32_t g_last_floating_osk_mode = -1;
static int32_t g_ugc_needs_legal = 0;
static uint32_t g_stats_store_count = 0u;
static uint32_t g_last_vib_l = 0u;
static uint32_t g_last_vib_r = 0u;
static uint32_t g_next_ticket = 1u;
static uint64_t g_next_lobby_id = 109775240000000001ULL;
static uint64_t g_next_ugc_id = 9000000001ULL;
static uint64_t g_ugc_seq = 1ULL;
static char g_ugc_dir[256];

/* Callback pending & drained rings */
static MangoCallbackEvent g_cb_pending[128];
static size_t g_cb_pending_head = 0u;
static size_t g_cb_pending_count = 0u;
static MangoCallbackEvent g_cb_ready[128];
static size_t g_cb_ready_head = 0u;
static size_t g_cb_ready_count = 0u;

static MangoAuthTicket g_tickets[MANGO_STEAM_MAX_AUTH_TICKETS];
static MangoCloudFile g_cloud[MANGO_STEAM_MAX_CLOUD_FILES];
static int32_t g_controllers[4];
static MangoKvPair g_rp[MANGO_STEAM_MAX_RICH_PRESENCE];
static MangoLobby g_lobbies[MANGO_STEAM_MAX_LOBBIES];
static int32_t g_stats[11];
static int32_t g_achs[20];
static MangoWorkshopItem g_ugc[MANGO_STEAM_MAX_WORKSHOP_ITEMS];

static void copy_slice_to_cstr(const uint8_t *src, size_t src_len, char *dst, size_t dst_cap) {
    if (!dst || dst_cap == 0u) return;
    if (!src || src_len == 0u) {
        dst[0] = '\0';
        return;
    }
    size_t n = src_len < (dst_cap - 1u) ? src_len : (dst_cap - 1u);
    memcpy(dst, src, n);
    dst[n] = '\0';
}

static int32_t write_cstr_out(const char *src, uint8_t *out, size_t cap) {
    if (!src) return 0;
    size_t n = strlen(src);
    if (!out || cap == 0u) return (int32_t)n;
    size_t copy_n = n < cap ? n : cap;
    if (copy_n > 0u) memcpy(out, src, copy_n);
    return (int32_t)copy_n;
}

static int32_t write_bytes_out(const uint8_t *src, size_t n, uint8_t *out, size_t cap) {
    if (!out || cap == 0u) return -1;
    if (n > cap) return -1;
    if (src && n > 0u) memcpy(out, src, n);
    return (int32_t)n;
}

static int is_safe_filename(const char *s) {
    if (!s || s[0] == '\0' || s[0] == '.') return 0;
    for (size_t i = 0u; s[i] != '\0'; i++) {
        char c = s[i];
        if (c == '/' || c == '\\' || c == ':' || (unsigned char)c < 0x20u) return 0;
        if (c == '.' && s[i + 1u] == '.') return 0;
    }
    return 1;
}

static int find_stat_idx(const char *name) {
    for (int i = 0; i < 11; i++) {
        if (strcmp(kCanonicalStats[i], name) == 0) return i;
    }
    return -1;
}

static int find_ach_idx(const char *id) {
    for (int i = 0; i < 20; i++) {
        if (strcmp(kCanonicalAchievements[i], id) == 0) return i;
    }
    return -1;
}

static int is_allowed_rp_key(const char *k) {
    for (int i = 0; i < 9; i++) {
        if (strcmp(kRichPresenceKeys[i], k) == 0) return 1;
    }
    return 0;
}

static void reset_all_state(void) {
    g_initialized = 0;
    g_online = 0;
    g_app_id = 0u;
    g_input_init = 0;
    g_cb_pending_head = 0u;
    g_cb_pending_count = 0u;
    g_cb_ready_head = 0u;
    g_cb_ready_count = 0u;
    g_overlay_last_target = -1;
    g_last_osk_max_chars = 0;
    g_last_floating_osk_mode = -1;
    g_last_vib_l = 0u;
    g_last_vib_r = 0u;
    memset(g_tickets, 0, sizeof(g_tickets));
    memset(g_cloud, 0, sizeof(g_cloud));
    memset(g_controllers, 0, sizeof(g_controllers));
    memset(g_rp, 0, sizeof(g_rp));
    memset(g_lobbies, 0, sizeof(g_lobbies));
    memset(g_stats, 0, sizeof(g_stats));
    memset(g_achs, 0, sizeof(g_achs));
    memset(g_ugc, 0, sizeof(g_ugc));
    g_ugc_dir[0] = '\0';
    g_cloud_fail_write = 0;
    g_cloud_fail_read = 0;
    g_ugc_needs_legal = 0;
    g_stats_store_count = 0u;
    g_next_ticket = 1u;
}

/* 1. Lifecycle & Manual Dispatch */
int32_t mango_steam_init(uint32_t app_id, int32_t allow_offline) {
    reset_all_state();
    if (allow_offline == 0) return 0;
    g_initialized = 1;
    g_online = 0;
    g_app_id = app_id;
    return 1;
}

void mango_steam_shutdown(void) {
    /* Cancel every tracked HAuthTicket handle cleanly */
    for (size_t i = 0u; i < MANGO_STEAM_MAX_AUTH_TICKETS; i++) {
        if (g_tickets[i].active) {
            g_tickets[i].active = 0;
            g_tickets[i].handle = 0u;
        }
    }
    /* Leave active lobbies cleanly */
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
        if (g_lobbies[i].used && g_lobbies[i].joined) {
            g_lobbies[i].joined = 0;
        }
    }
    g_input_init = 0;
    g_initialized = 0;
    g_online = 0;
    g_app_id = 0u;
}

int32_t mango_steam_is_initialized(void) { return g_initialized; }
int32_t mango_steam_is_online(void) { return g_online; }

int32_t mango_steam_restart_app_if_necessary(uint32_t app_id, int32_t is_packaged, int32_t is_smoke, int32_t allow_offline) {
    if (!is_packaged || is_smoke || allow_offline || app_id == 480u) return 0;
    /* Offline mock cannot relaunch through Steam client */
    return 0;
}

uint32_t mango_steam_get_app_id(void) { return g_app_id; }

int32_t mango_steam_push_mock_callback(int32_t cb_id, int32_t reason, const uint8_t *lobby, size_t lobby_len, const uint8_t *friend_id, size_t friend_len) {
    if (!g_initialized) return 0;
    if (g_cb_pending_count >= 128u) return 0;
    size_t idx = (g_cb_pending_head + g_cb_pending_count) % 128u;
    g_cb_pending[idx].cb_id = cb_id;
    g_cb_pending[idx].reason = reason;
    copy_slice_to_cstr(lobby, lobby_len, g_cb_pending[idx].lobby, sizeof(g_cb_pending[idx].lobby));
    copy_slice_to_cstr(friend_id, friend_len, g_cb_pending[idx].friend_id, sizeof(g_cb_pending[idx].friend_id));
    g_cb_pending_count++;
    return 1;
}

uint32_t mango_steam_run_frame(void) {
    if (!g_initialized) return 0u;
    uint32_t drained = 0u;
    while (drained < MANGO_STEAM_MAX_CALLBACKS_PER_FRAME && g_cb_pending_count > 0u) {
        MangoCallbackEvent ev = g_cb_pending[g_cb_pending_head];
        g_cb_pending_head = (g_cb_pending_head + 1u) % 128u;
        g_cb_pending_count--;
        if (ev.cb_id == 1) g_online = 1;
        else if (ev.cb_id == 2) g_online = 0;
        if (g_cb_ready_count < 128u) {
            size_t ridx = (g_cb_ready_head + g_cb_ready_count) % 128u;
            g_cb_ready[ridx] = ev;
            g_cb_ready_count++;
        }
        drained++;
    }
    return drained;
}

int32_t mango_steam_poll_event(int32_t *out_cb_id, size_t cb_len, int32_t *out_reason, size_t reason_len, uint8_t *out_lobby, size_t lobby_cap, uint8_t *out_friend, size_t friend_cap) {
    if (g_cb_ready_count == 0u) return 0;
    MangoCallbackEvent ev = g_cb_ready[g_cb_ready_head];
    g_cb_ready_head = (g_cb_ready_head + 1u) % 128u;
    g_cb_ready_count--;
    if (out_cb_id && cb_len > 0u) *out_cb_id = ev.cb_id;
    if (out_reason && reason_len > 0u) *out_reason = ev.reason;
    if (out_lobby && lobby_cap > 0u) (void)write_cstr_out(ev.lobby, out_lobby, lobby_cap);
    if (out_friend && friend_cap > 0u) (void)write_cstr_out(ev.friend_id, out_friend, friend_cap);
    return 1;
}

/* 2. ISteamApps */
uint32_t mango_steam_apps_build_id(void) { return 0u; }
int32_t mango_steam_apps_language(uint8_t *out_buf, size_t cap) { return write_cstr_out("english", out_buf, cap); }
int32_t mango_steam_apps_available_languages(uint8_t *out_buf, size_t cap) { return write_cstr_out("english", out_buf, cap); }
int32_t mango_steam_apps_beta_name(uint8_t *out_buf, size_t cap) { return write_cstr_out("", out_buf, cap); }
int32_t mango_steam_apps_is_subscribed(void) { return 0; }
int32_t mango_steam_apps_is_low_violence(void) { return 0; }
int32_t mango_steam_apps_is_dlc_installed(uint32_t dlc_app_id) { (void)dlc_app_id; return 0; }

/* 3. ISteamUser */
int32_t mango_steam_user_get_steam_id(uint8_t *out_buf, size_t cap) {
    return write_cstr_out(g_online ? "76561198000000001" : "offline-local", out_buf, cap);
}

int32_t mango_steam_user_get_auth_ticket(const uint8_t *identity, size_t id_len, uint32_t *out_handle, size_t handle_len, uint8_t *out_hex, size_t hex_cap) {
    if (!g_initialized) return 0;
    size_t slot = MANGO_STEAM_MAX_AUTH_TICKETS;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_AUTH_TICKETS; i++) {
        if (!g_tickets[i].active) { slot = i; break; }
    }
    if (slot == MANGO_STEAM_MAX_AUTH_TICKETS) return 0;
    uint32_t h = g_next_ticket++;
    if (h == 0u) h = g_next_ticket++;
    g_tickets[slot].handle = h;
    g_tickets[slot].active = 1;
    copy_slice_to_cstr(identity, id_len, g_tickets[slot].identity, sizeof(g_tickets[slot].identity));
    if (out_handle && handle_len > 0u) *out_handle = h;
    char hex[32];
    int hn = snprintf(hex, sizeof(hex), "534d5754%08x", h);
    if (hn > 0 && out_hex && hex_cap > 0u) {
        (void)write_cstr_out(hex, out_hex, hex_cap);
    }
    return 1;
}

int32_t mango_steam_user_cancel_auth_ticket(uint32_t handle) {
    if (handle == 0u) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_AUTH_TICKETS; i++) {
        if (g_tickets[i].active && g_tickets[i].handle == handle) {
            g_tickets[i].active = 0;
            g_tickets[i].handle = 0u;
            return 1;
        }
    }
    return 0;
}

uint32_t mango_steam_user_active_auth_ticket_count(void) {
    uint32_t c = 0u;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_AUTH_TICKETS; i++) {
        if (g_tickets[i].active) c++;
    }
    return c;
}

/* 4. ISteamRemoteStorage */
int32_t mango_steam_cloud_enabled_account(void) { return g_cloud_acct; }
int32_t mango_steam_cloud_enabled_app(void) { return g_cloud_app; }
void mango_steam_cloud_set_mock_enabled(int32_t account_on, int32_t app_on) {
    g_cloud_acct = account_on ? 1 : 0;
    g_cloud_app = app_on ? 1 : 0;
}
void mango_steam_cloud_inject_fault(int32_t fail_next_write, int32_t fail_next_read) {
    g_cloud_fail_write = fail_next_write ? 1 : 0;
    g_cloud_fail_read = fail_next_read ? 1 : 0;
}

int32_t mango_steam_cloud_file_write(const uint8_t *name, size_t name_len, const uint8_t *data, size_t data_len) {
    if (!g_initialized) return 0;
    if (g_cloud_fail_write) { g_cloud_fail_write = 0; return 0; }
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname) || data_len > MANGO_STEAM_MAX_CLOUD_DATA) return 0;
    size_t slot = MANGO_STEAM_MAX_CLOUD_FILES;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) { slot = i; break; }
        if (!g_cloud[i].used && slot == MANGO_STEAM_MAX_CLOUD_FILES) slot = i;
    }
    if (slot == MANGO_STEAM_MAX_CLOUD_FILES) return 0;
    g_cloud[slot].used = 1;
    strncpy(g_cloud[slot].name, cname, sizeof(g_cloud[slot].name) - 1u);
    g_cloud[slot].name[sizeof(g_cloud[slot].name) - 1u] = '\0';
    if (data && data_len > 0u) memcpy(g_cloud[slot].data, data, data_len);
    g_cloud[slot].len = data_len;
    return 1;
}

int32_t mango_steam_cloud_file_exists(const uint8_t *name, size_t name_len) {
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) return 1;
    }
    return 0;
}

int32_t mango_steam_cloud_file_read(const uint8_t *name, size_t name_len, uint8_t *out_buf, size_t cap) {
    if (!g_initialized) return -1;
    if (g_cloud_fail_read) { g_cloud_fail_read = 0; return -1; }
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return -1;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) {
            return write_bytes_out(g_cloud[i].data, g_cloud[i].len, out_buf, cap);
        }
    }
    return -1;
}

int32_t mango_steam_cloud_file_delete(const uint8_t *name, size_t name_len) {
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) {
            g_cloud[i].used = 0;
            g_cloud[i].name[0] = '\0';
            g_cloud[i].len = 0u;
            return 1;
        }
    }
    return 0;
}

int32_t mango_steam_cloud_get_file_count(void) {
    int32_t c = 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used) c++;
    }
    return c;
}

int32_t mango_steam_cloud_get_file_name_and_size(int32_t idx, uint8_t *out_name, size_t name_cap, uint32_t *out_size, size_t size_len) {
    if (idx < 0) return -1;
    int32_t seen = 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (!g_cloud[i].used) continue;
        if (seen == idx) {
            if (out_size && size_len > 0u) *out_size = (uint32_t)g_cloud[i].len;
            return write_cstr_out(g_cloud[i].name, out_name, name_cap);
        }
        seen++;
    }
    return -1;
}

/* 5. ISteamInput */
int32_t mango_steam_input_init(void) {
    if (!g_initialized) return 0;
    g_input_init = 1;
    return 1;
}
void mango_steam_input_shutdown(void) { g_input_init = 0; g_last_vib_l = 0u; g_last_vib_r = 0u; }
uint32_t mango_steam_input_get_connected_count(void) {
    uint32_t c = 0u;
    for (int i = 0; i < 4; i++) if (g_controllers[i] > 0) c++;
    return c;
}
int32_t mango_steam_input_get_controller_type(uint32_t idx) {
    if (idx >= 4u) return 0;
    if (g_controllers[idx] > 0) return g_controllers[idx];
    if (idx == 0u && g_is_steam_deck) return 1;
    return 0;
}
void mango_steam_input_set_mock_controller(uint32_t idx, int32_t kind) {
    if (idx < 4u && kind >= 0 && kind <= 7) g_controllers[idx] = kind;
}
int32_t mango_steam_input_trigger_vibration(uint32_t idx, uint32_t left_u16, uint32_t right_u16) {
    if (!g_input_init || idx >= 4u || g_controllers[idx] <= 0) return 0;
    g_last_vib_l = left_u16 > 65535u ? 65535u : left_u16;
    g_last_vib_r = right_u16 > 65535u ? 65535u : right_u16;
    return 1;
}
uint32_t mango_steam_input_last_vibration_left(void) { return g_last_vib_l; }
uint32_t mango_steam_input_last_vibration_right(void) { return g_last_vib_r; }

/* 6. ISteamFriends + Overlay + Rich Presence */
int32_t mango_steam_friends_persona_name(uint8_t *out_buf, size_t cap) {
    return write_cstr_out(g_online ? "Mango Creator" : "Local Creator", out_buf, cap);
}
int32_t mango_steam_friends_steam_level(void) { return g_online ? 12 : 0; }

int32_t mango_steam_friends_set_rich_presence(const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len) {
    if (!g_initialized) return 0;
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    if (!is_allowed_rp_key(ck)) return 0;
    size_t slot = MANGO_STEAM_MAX_RICH_PRESENCE;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_RICH_PRESENCE; i++) {
        if (g_rp[i].used && strcmp(g_rp[i].key, ck) == 0) { slot = i; break; }
        if (!g_rp[i].used && slot == MANGO_STEAM_MAX_RICH_PRESENCE) slot = i;
    }
    if (slot == MANGO_STEAM_MAX_RICH_PRESENCE) return 0;
    g_rp[slot].used = 1;
    strncpy(g_rp[slot].key, ck, sizeof(g_rp[slot].key) - 1u);
    g_rp[slot].key[sizeof(g_rp[slot].key) - 1u] = '\0';
    copy_slice_to_cstr(val, val_len, g_rp[slot].val, sizeof(g_rp[slot].val));
    return 1;
}

int32_t mango_steam_friends_get_rich_presence(const uint8_t *key, size_t key_len, uint8_t *out_buf, size_t cap) {
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    for (size_t i = 0u; i < MANGO_STEAM_MAX_RICH_PRESENCE; i++) {
        if (g_rp[i].used && strcmp(g_rp[i].key, ck) == 0) {
            return write_cstr_out(g_rp[i].val, out_buf, cap);
        }
    }
    return 0;
}

void mango_steam_friends_clear_rich_presence(void) {
    memset(g_rp, 0, sizeof(g_rp));
}

int32_t mango_steam_overlay_activate(int32_t target_id, const uint8_t *arg, size_t arg_len) {
    if (!g_initialized || target_id < 0 || target_id > 10) return 0;
    if (target_id == 8 && (!arg || arg_len == 0u)) return 0;
    g_overlay_last_target = target_id;
    return 1;
}

int32_t mango_steam_overlay_activate_invite(uint64_t lobby_id) {
    if (!g_initialized || lobby_id == 0ULL) return 0;
    g_overlay_last_target = 0;
    return 1;
}

int32_t mango_steam_overlay_last_target(void) { return g_overlay_last_target; }

/* 7. ISteamMatchmaking (Share Lobbies) */
static MangoLobby *find_lobby(uint64_t id) {
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
        if (g_lobbies[i].used && g_lobbies[i].id == id) return &g_lobbies[i];
    }
    return NULL;
}

int32_t mango_steam_lobby_create(int32_t max_members, uint64_t *out_lobby_id, size_t lobby_id_len) {
    if (!g_initialized || max_members < 1 || max_members > 8) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
        if (!g_lobbies[i].used) {
            memset(&g_lobbies[i], 0, sizeof(g_lobbies[i]));
            g_lobbies[i].used = 1;
            g_lobbies[i].joined = 1;
            g_lobbies[i].max_members = max_members;
            g_lobbies[i].id = g_next_lobby_id++;
            if (out_lobby_id && lobby_id_len > 0u) *out_lobby_id = g_lobbies[i].id;
            char conn[64];
            snprintf(conn, sizeof(conn), "+connect_lobby %llu", (unsigned long long)g_lobbies[i].id);
            (void)mango_steam_friends_set_rich_presence((const uint8_t *)"connect", 7u, (const uint8_t *)conn, strlen(conn));
            return 1;
        }
    }
    return 0;
}

int32_t mango_steam_lobby_set_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len) {
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) return 0;
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    if (strcmp(ck, "shareCode") == 0 && val_len > MANGO_STEAM_MAX_SHARE_CODE) return 0;
    size_t slot = MANGO_STEAM_MAX_LOBBY_KEYS;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBY_KEYS; i++) {
        if (lb->data[i].used && strcmp(lb->data[i].key, ck) == 0) { slot = i; break; }
        if (!lb->data[i].used && slot == MANGO_STEAM_MAX_LOBBY_KEYS) slot = i;
    }
    if (slot == MANGO_STEAM_MAX_LOBBY_KEYS) return 0;
    lb->data[slot].used = 1;
    strncpy(lb->data[slot].key, ck, sizeof(lb->data[slot].key) - 1u);
    lb->data[slot].key[sizeof(lb->data[slot].key) - 1u] = '\0';
    copy_slice_to_cstr(val, val_len, lb->data[slot].val, sizeof(lb->data[slot].val));
    return 1;
}

int32_t mango_steam_lobby_get_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, uint8_t *out_buf, size_t cap) {
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) return 0;
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBY_KEYS; i++) {
        if (lb->data[i].used && strcmp(lb->data[i].key, ck) == 0) {
            return write_cstr_out(lb->data[i].val, out_buf, cap);
        }
    }
    return 0;
}

int32_t mango_steam_lobby_join(uint64_t lobby_id) {
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) return 0;
    lb->joined = 1;
    return 1;
}

int32_t mango_steam_lobby_leave(uint64_t lobby_id) {
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) return 0;
    lb->joined = 0;
    (void)mango_steam_friends_set_rich_presence((const uint8_t *)"connect", 7u, (const uint8_t *)"", 0u);
    return 1;
}

int32_t mango_steam_lobby_parse_connect_arg(const uint8_t *arg, size_t arg_len, uint64_t *out_lobby_id, size_t lobby_id_len) {
    char buf[160];
    copy_slice_to_cstr(arg, arg_len, buf, sizeof(buf));
    const char *p = NULL;
    if (strncmp(buf, "+connect_lobby ", 15u) == 0) p = buf + 15;
    else if (strncmp(buf, "--connect_lobby=", 16u) == 0) p = buf + 16;
    else if (strncmp(buf, "--connect_lobby ", 16u) == 0) p = buf + 16;
    if (!p || *p == '\0') return 0;
    uint64_t val = 0ULL;
    size_t digits = 0u;
    for (; p[digits] != '\0'; digits++) {
        char c = p[digits];
        if (c < '0' || c > '9') return 0;
        uint64_t d = (uint64_t)(c - '0');
        if (val > (UINT64_MAX - d) / 10ULL) return 0;
        val = val * 10ULL + d;
    }
    if (digits == 0u || val == 0ULL) return 0;
    if (out_lobby_id && lobby_id_len > 0u) *out_lobby_id = val;
    return 1;
}

/* 8. ISteamUserStats (11 Stats) */
int32_t mango_steam_stats_get_i32(const uint8_t *name, size_t name_len, int32_t *out_val, size_t val_len) {
    char cn[64];
    copy_slice_to_cstr(name, name_len, cn, sizeof(cn));
    int idx = find_stat_idx(cn);
    if (idx < 0) return 0;
    if (out_val && val_len > 0u) *out_val = g_stats[idx];
    return 1;
}

int32_t mango_steam_stats_set_i32(const uint8_t *name, size_t name_len, int32_t val) {
    char cn[64];
    copy_slice_to_cstr(name, name_len, cn, sizeof(cn));
    int idx = find_stat_idx(cn);
    if (idx < 0 || val < 0) return 0;
    g_stats[idx] = val;
    return 1;
}

int32_t mango_steam_stats_store(void) {
    if (!g_initialized) return 0;
    g_stats_store_count++;
    return 1;
}

uint32_t mango_steam_stats_store_count(void) { return g_stats_store_count; }

/* 9. ISteamUserStats (20 Achievements) */
int32_t mango_steam_ach_get(const uint8_t *id, size_t id_len) {
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    return idx >= 0 ? g_achs[idx] : 0;
}

int32_t mango_steam_ach_set(const uint8_t *id, size_t id_len) {
    if (!g_initialized) return 0;
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    if (idx < 0) return 0;
    g_achs[idx] = 1;
    return 1;
}

int32_t mango_steam_ach_clear(const uint8_t *id, size_t id_len) {
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    if (idx < 0) return 0;
    g_achs[idx] = 0;
    return 1;
}

uint32_t mango_steam_ach_unlocked_count(void) {
    uint32_t c = 0u;
    for (int i = 0; i < 20; i++) if (g_achs[i]) c++;
    return c;
}

/* 10. ISteamUtils + Deck OSK */
int32_t mango_steam_utils_is_steam_deck(void) { return g_is_steam_deck; }
void mango_steam_utils_set_mock_steam_deck(int32_t on) { g_is_steam_deck = on ? 1 : 0; }
uint64_t mango_steam_utils_server_real_time(void) {
    time_t t = time(NULL);
    return t > 0 ? (uint64_t)t : 0ULL;
}

int32_t mango_steam_utils_show_gamepad_text_input(
    int32_t input_mode,
    int32_t line_mode,
    const uint8_t *desc,
    size_t desc_len,
    int32_t max_chars,
    const uint8_t *existing,
    size_t existing_len,
    uint8_t *out_buf,
    size_t cap
) {
    (void)input_mode;
    (void)line_mode;
    (void)desc;
    (void)desc_len;
    if (!g_initialized) return -1;
    int32_t clamped = max_chars;
    if (clamped < 1) clamped = 1;
    if (clamped > MANGO_STEAM_MAX_OSK_CHARS) clamped = MANGO_STEAM_MAX_OSK_CHARS;
    g_last_osk_max_chars = clamped;
    size_t limit = (size_t)clamped < cap ? (size_t)clamped : cap;
    size_t n = existing_len < limit ? existing_len : limit;
    if (existing && out_buf && n > 0u) memcpy(out_buf, existing, n);
    return (int32_t)n;
}

int32_t mango_steam_utils_last_osk_max_chars(void) { return g_last_osk_max_chars; }

int32_t mango_steam_utils_show_floating_osk(int32_t mode, int32_t x, int32_t y, int32_t w, int32_t h) {
    (void)x;
    (void)y;
    if (!g_initialized || mode < 0 || mode > 3 || w < 1 || h < 1) return 0;
    g_last_floating_osk_mode = mode;
    return 1;
}

int32_t mango_steam_utils_last_floating_osk_mode(void) { return g_last_floating_osk_mode; }

/* 11. ISteamUGC (Workshop) */
static MangoWorkshopItem *find_ugc(uint64_t id) {
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (g_ugc[i].used && g_ugc[i].id == id) return &g_ugc[i];
    }
    return NULL;
}

static void persist_ugc_index_if_configured(void) {
    if (g_ugc_dir[0] == '\0') return;
    char tmp_path[320];
    char dst_path[300];
    int tn = snprintf(tmp_path, sizeof(tmp_path), "%s/index.json.tmp", g_ugc_dir);
    int dn = snprintf(dst_path, sizeof(dst_path), "%s/index.json", g_ugc_dir);
    if (tn <= 0 || dn <= 0 || (size_t)tn >= sizeof(tmp_path) || (size_t)dn >= sizeof(dst_path)) return;
    FILE *fp = fopen(tmp_path, "wb");
    if (!fp) return;
    fputs("[", fp);
    int first = 1;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (!g_ugc[i].used) continue;
        if (!first) fputs(",", fp);
        first = 0;
        fprintf(fp, "{\"id\":\"%llu\",\"title\":\"%s\",\"visibility\":%d,\"votesUp\":%d,\"subscribed\":%s}",
            (unsigned long long)g_ugc[i].id,
            g_ugc[i].title,
            g_ugc[i].visibility,
            g_ugc[i].votes_up,
            g_ugc[i].subscribed ? "true" : "false");
    }
    fputs("]\n", fp);
    if (fclose(fp) == 0) {
        (void)rename(tmp_path, dst_path);
    } else {
        (void)remove(tmp_path);
    }
}

void mango_steam_ugc_set_needs_legal_agreement(int32_t needs_agree) {
    g_ugc_needs_legal = needs_agree ? 1 : 0;
}

int32_t mango_steam_ugc_set_dir(const uint8_t *dir, size_t dir_len) {
    char buf[256];
    copy_slice_to_cstr(dir, dir_len, buf, sizeof(buf));
    if (strstr(buf, "..") != NULL) return 0;
    strncpy(g_ugc_dir, buf, sizeof(g_ugc_dir) - 1u);
    g_ugc_dir[sizeof(g_ugc_dir) - 1u] = '\0';
    return 1;
}

int32_t mango_steam_ugc_create_item(uint64_t *out_file_id, size_t file_id_len) {
    if (!g_initialized) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (!g_ugc[i].used) {
            memset(&g_ugc[i], 0, sizeof(g_ugc[i]));
            g_ugc[i].used = 1;
            g_ugc[i].id = g_next_ugc_id++;
            g_ugc[i].updated_seq = g_ugc_seq++;
            if (out_file_id && file_id_len > 0u) *out_file_id = g_ugc[i].id;
            return 1;
        }
    }
    return 0;
}

int32_t mango_steam_ugc_submit_item(
    uint64_t file_id,
    const uint8_t *title,
    size_t title_len,
    const uint8_t *tags_csv,
    size_t tags_len,
    int32_t visibility,
    uint32_t declared_content_bytes,
    const uint8_t *content,
    size_t content_len
) {
    if (!g_initialized) return 0;
    if (visibility < 0 || visibility > 3) return 0;
    if (declared_content_bytes > MANGO_STEAM_MAX_WORKSHOP_BYTES || content_len > MANGO_STEAM_MAX_WORKSHOP_BYTES) return 0;
    if (content_len > MANGO_STEAM_MAX_WORKSHOP_MEM_CONTENT) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    if (g_ugc_needs_legal) {
        g_overlay_last_target = 9; /* legal_agreement overlay redirect */
        return -2;
    }
    copy_slice_to_cstr(title, title_len, it->title, sizeof(it->title));
    copy_slice_to_cstr(tags_csv, tags_len, it->tags, sizeof(it->tags));
    it->visibility = visibility;
    it->subscribed = 1;
    it->votes_up = it->votes_up > 0 ? it->votes_up : 1;
    it->updated_seq = g_ugc_seq++;
    if (content && content_len > 0u) memcpy(it->content, content, content_len);
    it->content_len = content_len;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_query_count(int32_t sort_mode) {
    (void)sort_mode;
    int32_t c = 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (g_ugc[i].used && g_ugc[i].title[0] != '\0') c++;
    }
    return c;
}

int32_t mango_steam_ugc_get_item_title(uint64_t file_id, uint8_t *out_buf, size_t cap) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    return write_cstr_out(it->title, out_buf, cap);
}

int32_t mango_steam_ugc_read_item_content(uint64_t file_id, uint8_t *out_buf, size_t cap) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return -1;
    return write_bytes_out(it->content, it->content_len, out_buf, cap);
}

int32_t mango_steam_ugc_subscribe(uint64_t file_id) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    it->subscribed = 1;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_unsubscribe(uint64_t file_id) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    it->subscribed = 0;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_vote(uint64_t file_id, int32_t vote_up) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    if (vote_up) it->votes_up++;
    else if (it->votes_up > 0) it->votes_up--;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_get_item_state(uint64_t file_id) {
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    int32_t flags = 0;
    if (it->subscribed) flags |= 1;
    if (it->content_len > 0u) flags |= 4;
    return flags;
}

int32_t mango_steam_ugc_get_votes(uint64_t file_id) {
    MangoWorkshopItem *it = find_ugc(file_id);
    return it ? it->votes_up : 0;
}
