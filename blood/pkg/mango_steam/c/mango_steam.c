#ifdef _WIN32
#define _CRT_SECURE_NO_WARNINGS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef HMODULE MangoDynLib;
#else
#define _POSIX_C_SOURCE 200809L
#include <dlfcn.h>
#include <limits.h>
#include <unistd.h>
typedef void *MangoDynLib;
#endif

#include "mango_steam.h"

#include <limits.h>
#include <stdbool.h>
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
    uint8_t *content;
    size_t content_cap;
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
static int32_t g_native_online = 0;
static uint32_t g_app_id = 0u;
static char g_custom_lib_path[512];

/* Dynamic flat-C-ABI Steamworks bindings (steam_api_flat.h, SDK 1.55–1.61+) */
typedef bool (*SteamRestartFn)(uint32_t);
typedef int32_t (*SteamInitFlatFn)(char *);
typedef bool (*SteamInitLegacyFn)(void);
typedef void (*SteamShutdownFn)(void);
typedef void (*SteamRunCallbacksFn)(void);
typedef void *(*SteamIfaceFn)(void);

typedef int32_t (*AppsBuildIdFn)(void *);
typedef const char *(*AppsStrFn)(void *);
typedef bool (*AppsBoolFn)(void *);
typedef bool (*AppsDlcFn)(void *, uint32_t);

typedef uint64_t (*UserSteamIdFn)(void *);
typedef void (*UserCancelTicketFn)(void *, uint32_t);

typedef bool (*RsBoolFn)(void *);
typedef bool (*RsFileWriteFn)(void *, const char *, const void *, int32_t);
typedef bool (*RsFileNameBoolFn)(void *, const char *);
typedef int32_t (*RsFileReadFn)(void *, const char *, void *, int32_t);
typedef int32_t (*RsFileCountFn)(void *);
typedef const char *(*RsFileNameAndSizeFn)(void *, int32_t, int32_t *);

typedef bool (*InputInitFn)(void *, bool);
typedef bool (*InputShutdownFn)(void *);
typedef void (*InputRunFrameFn)(void *, bool);
typedef int32_t (*InputGetConnectedFn)(void *, uint64_t *);
typedef int32_t (*InputGetTypeFn)(void *, uint64_t);
typedef void (*InputVibrateFn)(void *, uint64_t, uint16_t, uint16_t);

typedef const char *(*FriendsStrFn)(void *);
typedef int32_t (*FriendsLevelFn)(void *);
typedef bool (*FriendsSetRpFn)(void *, const char *, const char *);
typedef void (*FriendsClearRpFn)(void *);
typedef void (*FriendsOverlayFn)(void *, const char *);
typedef void (*FriendsOverlayWebFn)(void *, const char *, int32_t);
typedef void (*FriendsOverlayInviteFn)(void *, uint64_t);

typedef void (*MmLeaveLobbyFn)(void *, uint64_t);
typedef bool (*MmSetLobbyDataFn)(void *, uint64_t, const char *, const char *);
typedef const char *(*MmGetLobbyDataFn)(void *, uint64_t, const char *);

typedef bool (*StatsGetI32Fn)(void *, const char *, int32_t *);
typedef bool (*StatsSetI32Fn)(void *, const char *, int32_t);
typedef bool (*StatsStoreFn)(void *);
typedef bool (*StatsGetAchFn)(void *, const char *, bool *);
typedef bool (*StatsNameBoolFn)(void *, const char *);

typedef bool (*UtilsBoolFn)(void *);
typedef uint32_t (*UtilsServerTimeFn)(void *);
typedef bool (*UtilsFloatingOskFn)(void *, int32_t, int32_t, int32_t, int32_t, int32_t);

typedef struct {
    MangoDynLib lib;
    SteamRestartFn restart_app;
    SteamInitFlatFn init_flat;
    SteamInitLegacyFn init_legacy;
    SteamShutdownFn shutdown;
    SteamRunCallbacksFn run_callbacks;

    void *apps;
    AppsBuildIdFn apps_build_id;
    AppsStrFn apps_lang;
    AppsStrFn apps_avail_langs;
    AppsBoolFn apps_subscribed;
    AppsBoolFn apps_low_violence;
    AppsDlcFn apps_dlc_installed;

    void *user;
    UserSteamIdFn user_steam_id;
    UserCancelTicketFn user_cancel_ticket;

    void *rs;
    RsBoolFn rs_enabled_acct;
    RsBoolFn rs_enabled_app;
    RsFileWriteFn rs_write;
    RsFileNameBoolFn rs_exists;
    RsFileReadFn rs_read;
    RsFileNameBoolFn rs_delete;
    RsFileCountFn rs_count;
    RsFileNameAndSizeFn rs_name_and_size;

    void *input;
    InputInitFn input_init;
    InputShutdownFn input_shutdown;
    InputRunFrameFn input_run_frame;
    InputGetConnectedFn input_get_connected;
    InputGetTypeFn input_get_type;
    InputVibrateFn input_vibrate;

    void *friends;
    FriendsStrFn friends_name;
    FriendsLevelFn friends_level;
    FriendsSetRpFn friends_set_rp;
    FriendsClearRpFn friends_clear_rp;
    FriendsOverlayFn friends_overlay;
    FriendsOverlayWebFn friends_overlay_web;
    FriendsOverlayInviteFn friends_overlay_invite;

    void *mm;
    MmLeaveLobbyFn mm_leave_lobby;
    MmSetLobbyDataFn mm_set_lobby_data;
    MmGetLobbyDataFn mm_get_lobby_data;

    void *stats;
    StatsGetI32Fn stats_get_i32;
    StatsSetI32Fn stats_set_i32;
    StatsStoreFn stats_store;
    StatsGetAchFn stats_get_ach;
    StatsNameBoolFn stats_set_ach;
    StatsNameBoolFn stats_clear_ach;

    void *utils;
    UtilsBoolFn utils_is_deck;
    UtilsServerTimeFn utils_server_time;
    UtilsFloatingOskFn utils_floating_osk;
} MangoNativeSteam;

static MangoNativeSteam g_native;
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
static MangoCloudFile *g_cloud = NULL;
static int32_t g_controllers[4];
static MangoKvPair g_rp[MANGO_STEAM_MAX_RICH_PRESENCE];
static MangoLobby *g_lobbies = NULL;
static int32_t g_stats[11];
static int32_t g_achs[20];
static MangoWorkshopItem *g_ugc = NULL;

static MangoCloudFile *ensure_cloud_store(void) {
    if (!g_cloud) {
        g_cloud = (MangoCloudFile *)calloc(MANGO_STEAM_MAX_CLOUD_FILES, sizeof(MangoCloudFile));
    }
    return g_cloud;
}

static MangoLobby *ensure_lobby_store(void) {
    if (!g_lobbies) {
        g_lobbies = (MangoLobby *)calloc(MANGO_STEAM_MAX_LOBBIES, sizeof(MangoLobby));
    }
    return g_lobbies;
}

static MangoWorkshopItem *ensure_ugc_store(void) {
    if (!g_ugc) {
        g_ugc = (MangoWorkshopItem *)calloc(MANGO_STEAM_MAX_WORKSHOP_ITEMS, sizeof(MangoWorkshopItem));
    }
    return g_ugc;
}

static void free_mock_stores(void) {
    free(g_cloud);
    g_cloud = NULL;
    free(g_lobbies);
    g_lobbies = NULL;
    if (g_ugc) {
        for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
            free(g_ugc[i].content);
            g_ugc[i].content = NULL;
            g_ugc[i].content_cap = 0u;
        }
        free(g_ugc);
        g_ugc = NULL;
    }
}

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
    if (!out || cap == 0u) return n > (size_t)INT32_MAX ? INT32_MAX : (int32_t)n;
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

static void dyn_close(MangoDynLib lib) {
    if (!lib) return;
#ifdef _WIN32
    (void)FreeLibrary(lib);
#else
    (void)dlclose(lib);
#endif
}

static MangoDynLib dyn_open(const char *path) {
    if (!path || path[0] == '\0') return NULL;
#ifdef _WIN32
    return LoadLibraryA(path);
#else
    return dlopen(path, RTLD_NOW | RTLD_LOCAL);
#endif
}

static void bind_sym(MangoDynLib lib, const char *name, void *fn_slot, size_t slot_sz) {
    if (!lib || !name || !fn_slot || slot_sz != sizeof(void *)) return;
#ifdef _WIN32
    FARPROC p = GetProcAddress(lib, name);
    memcpy(fn_slot, &p, slot_sz);
#else
    void *p = dlsym(lib, name);
    memcpy(fn_slot, &p, slot_sz);
#endif
}

static void *resolve_iface(MangoDynLib lib, const char *primary, const char *fallback) {
    SteamIfaceFn fn = NULL;
    bind_sym(lib, primary, &fn, sizeof(fn));
    if (!fn && fallback) bind_sym(lib, fallback, &fn, sizeof(fn));
    return fn ? fn() : NULL;
}

static MangoDynLib try_open_steam_lib(void) {
    const char *force_off = getenv("MANGO_STEAM_FORCE_OFFLINE");
    if (force_off && strcmp(force_off, "1") == 0) return NULL;
    if (g_custom_lib_path[0] != '\0') {
        return dyn_open(g_custom_lib_path);
    }
    const char *env_lib = getenv("MANGO_STEAM_API_LIB");
    if (!env_lib || env_lib[0] == '\0') env_lib = getenv("STEAM_API_LIB");
    if (env_lib && env_lib[0] != '\0') {
        return dyn_open(env_lib);
    }
#ifdef _WIN32
    return dyn_open("steam_api64.dll");
#elif defined(__APPLE__)
    static const char *const kCandidates[] = {
        "@executable_path/libsteam_api.dylib",
        "@executable_path/../Frameworks/libsteam_api.dylib",
        "@executable_path/../Resources/libsteam_api.dylib",
        "libsteam_api.dylib",
    };
    for (size_t i = 0u; i < sizeof(kCandidates) / sizeof(kCandidates[0]); i++) {
        MangoDynLib h = dyn_open(kCandidates[i]);
        if (h) return h;
    }
    return NULL;
#else
    char exe_path[PATH_MAX];
    ssize_t exe_len = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1u);
    if (exe_len > 0) {
        exe_path[exe_len] = '\0';
        char *slash = strrchr(exe_path, '/');
        if (slash) {
            *slash = '\0';
            char sibling[PATH_MAX + 32];
            int n = snprintf(sibling, sizeof(sibling), "%s/libsteam_api.so", exe_path);
            if (n > 0 && (size_t)n < sizeof(sibling)) {
                MangoDynLib h = dyn_open(sibling);
                if (h) return h;
            }
        }
    }
    static const char *const kCandidates[] = {
        "libsteam_api.so",
    };
    for (size_t i = 0u; i < sizeof(kCandidates) / sizeof(kCandidates[0]); i++) {
        MangoDynLib h = dyn_open(kCandidates[i]);
        if (h) return h;
    }
    return NULL;
#endif
}

static void bind_native_interfaces(MangoDynLib lib) {
    g_native.apps = resolve_iface(lib, "SteamAPI_SteamApps_v009", "SteamAPI_SteamApps_v008");
    if (g_native.apps) {
        bind_sym(lib, "SteamAPI_ISteamApps_GetAppBuildId", &g_native.apps_build_id, sizeof(g_native.apps_build_id));
        bind_sym(lib, "SteamAPI_ISteamApps_GetCurrentGameLanguage", &g_native.apps_lang, sizeof(g_native.apps_lang));
        bind_sym(lib, "SteamAPI_ISteamApps_GetAvailableGameLanguages", &g_native.apps_avail_langs, sizeof(g_native.apps_avail_langs));
        bind_sym(lib, "SteamAPI_ISteamApps_BIsSubscribed", &g_native.apps_subscribed, sizeof(g_native.apps_subscribed));
        bind_sym(lib, "SteamAPI_ISteamApps_BIsLowViolence", &g_native.apps_low_violence, sizeof(g_native.apps_low_violence));
        bind_sym(lib, "SteamAPI_ISteamApps_BIsDlcInstalled", &g_native.apps_dlc_installed, sizeof(g_native.apps_dlc_installed));
    }

    g_native.user = resolve_iface(lib, "SteamAPI_SteamUser_v023", "SteamAPI_SteamUser_v021");
    if (g_native.user) {
        bind_sym(lib, "SteamAPI_ISteamUser_GetSteamID", &g_native.user_steam_id, sizeof(g_native.user_steam_id));
        bind_sym(lib, "SteamAPI_ISteamUser_CancelAuthTicket", &g_native.user_cancel_ticket, sizeof(g_native.user_cancel_ticket));
    }

    g_native.rs = resolve_iface(lib, "SteamAPI_SteamRemoteStorage_v016", "SteamAPI_SteamRemoteStorage_v014");
    if (g_native.rs) {
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_IsCloudEnabledForAccount", &g_native.rs_enabled_acct, sizeof(g_native.rs_enabled_acct));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_IsCloudEnabledForApp", &g_native.rs_enabled_app, sizeof(g_native.rs_enabled_app));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_FileWrite", &g_native.rs_write, sizeof(g_native.rs_write));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_FileExists", &g_native.rs_exists, sizeof(g_native.rs_exists));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_FileRead", &g_native.rs_read, sizeof(g_native.rs_read));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_FileDelete", &g_native.rs_delete, sizeof(g_native.rs_delete));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_GetFileCount", &g_native.rs_count, sizeof(g_native.rs_count));
        bind_sym(lib, "SteamAPI_ISteamRemoteStorage_GetFileNameAndSize", &g_native.rs_name_and_size, sizeof(g_native.rs_name_and_size));
    }

    g_native.input = resolve_iface(lib, "SteamAPI_SteamInput_v006", "SteamAPI_SteamInput_v005");
    if (g_native.input) {
        bind_sym(lib, "SteamAPI_ISteamInput_Init", &g_native.input_init, sizeof(g_native.input_init));
        bind_sym(lib, "SteamAPI_ISteamInput_Shutdown", &g_native.input_shutdown, sizeof(g_native.input_shutdown));
        bind_sym(lib, "SteamAPI_ISteamInput_RunFrame", &g_native.input_run_frame, sizeof(g_native.input_run_frame));
        bind_sym(lib, "SteamAPI_ISteamInput_GetConnectedControllers", &g_native.input_get_connected, sizeof(g_native.input_get_connected));
        bind_sym(lib, "SteamAPI_ISteamInput_GetInputTypeForHandle", &g_native.input_get_type, sizeof(g_native.input_get_type));
        bind_sym(lib, "SteamAPI_ISteamInput_TriggerVibration", &g_native.input_vibrate, sizeof(g_native.input_vibrate));
    }

    g_native.friends = resolve_iface(lib, "SteamAPI_SteamFriends_v018", "SteamAPI_SteamFriends_v017");
    if (g_native.friends) {
        bind_sym(lib, "SteamAPI_ISteamFriends_GetPersonaName", &g_native.friends_name, sizeof(g_native.friends_name));
        bind_sym(lib, "SteamAPI_ISteamFriends_GetPlayerSteamLevel", &g_native.friends_level, sizeof(g_native.friends_level));
        bind_sym(lib, "SteamAPI_ISteamFriends_SetRichPresence", &g_native.friends_set_rp, sizeof(g_native.friends_set_rp));
        bind_sym(lib, "SteamAPI_ISteamFriends_ClearRichPresence", &g_native.friends_clear_rp, sizeof(g_native.friends_clear_rp));
        bind_sym(lib, "SteamAPI_ISteamFriends_ActivateGameOverlay", &g_native.friends_overlay, sizeof(g_native.friends_overlay));
        bind_sym(lib, "SteamAPI_ISteamFriends_ActivateGameOverlayToWebPage", &g_native.friends_overlay_web, sizeof(g_native.friends_overlay_web));
        bind_sym(lib, "SteamAPI_ISteamFriends_ActivateGameOverlayInviteDialog", &g_native.friends_overlay_invite, sizeof(g_native.friends_overlay_invite));
    }

    g_native.mm = resolve_iface(lib, "SteamAPI_SteamMatchmaking_v009", NULL);
    if (g_native.mm) {
        bind_sym(lib, "SteamAPI_ISteamMatchmaking_LeaveLobby", &g_native.mm_leave_lobby, sizeof(g_native.mm_leave_lobby));
        bind_sym(lib, "SteamAPI_ISteamMatchmaking_SetLobbyData", &g_native.mm_set_lobby_data, sizeof(g_native.mm_set_lobby_data));
        bind_sym(lib, "SteamAPI_ISteamMatchmaking_GetLobbyData", &g_native.mm_get_lobby_data, sizeof(g_native.mm_get_lobby_data));
    }

    g_native.stats = resolve_iface(lib, "SteamAPI_SteamUserStats_v013", "SteamAPI_SteamUserStats_v012");
    if (g_native.stats) {
        bind_sym(lib, "SteamAPI_ISteamUserStats_GetStatInt32", &g_native.stats_get_i32, sizeof(g_native.stats_get_i32));
        bind_sym(lib, "SteamAPI_ISteamUserStats_SetStatInt32", &g_native.stats_set_i32, sizeof(g_native.stats_set_i32));
        bind_sym(lib, "SteamAPI_ISteamUserStats_StoreStats", &g_native.stats_store, sizeof(g_native.stats_store));
        bind_sym(lib, "SteamAPI_ISteamUserStats_GetAchievement", &g_native.stats_get_ach, sizeof(g_native.stats_get_ach));
        bind_sym(lib, "SteamAPI_ISteamUserStats_SetAchievement", &g_native.stats_set_ach, sizeof(g_native.stats_set_ach));
        bind_sym(lib, "SteamAPI_ISteamUserStats_ClearAchievement", &g_native.stats_clear_ach, sizeof(g_native.stats_clear_ach));
    }

    g_native.utils = resolve_iface(lib, "SteamAPI_SteamUtils_v010", "SteamAPI_SteamUtils_v009");
    if (g_native.utils) {
        bind_sym(lib, "SteamAPI_ISteamUtils_IsSteamRunningOnSteamDeck", &g_native.utils_is_deck, sizeof(g_native.utils_is_deck));
        bind_sym(lib, "SteamAPI_ISteamUtils_GetServerRealTime", &g_native.utils_server_time, sizeof(g_native.utils_server_time));
        bind_sym(lib, "SteamAPI_ISteamUtils_ShowFloatingGamepadTextInput", &g_native.utils_floating_osk, sizeof(g_native.utils_floating_osk));
    }
}

static void unload_native_steam(bool call_shutdown) {
    if (call_shutdown && g_native_online && g_native.shutdown) {
        g_native.shutdown();
    }
    MangoDynLib lib = g_native.lib;
    memset(&g_native, 0, sizeof(g_native));
    g_native_online = 0;
    if (lib) dyn_close(lib);
}

static void reset_all_state(void) {
    g_initialized = 0;
    g_online = 0;
    g_native_online = 0;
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
    memset(g_controllers, 0, sizeof(g_controllers));
    memset(g_rp, 0, sizeof(g_rp));
    memset(g_stats, 0, sizeof(g_stats));
    memset(g_achs, 0, sizeof(g_achs));
    memset(g_cb_pending, 0, sizeof(g_cb_pending));
    memset(g_cb_ready, 0, sizeof(g_cb_ready));
    free_mock_stores();
    g_ugc_dir[0] = '\0';
    g_cloud_fail_write = 0;
    g_cloud_fail_read = 0;
    g_ugc_needs_legal = 0;
    g_stats_store_count = 0u;
    g_next_ticket = 1u;
    g_next_lobby_id = 109775240000000001ULL;
    g_next_ugc_id = 9000000001ULL;
    g_ugc_seq = 1ULL;
}

/* 1. Lifecycle & Manual Dispatch */
int32_t mango_steam_set_library_path(const uint8_t *path, size_t path_len) {
    if (!path || path_len == 0u) {
        g_custom_lib_path[0] = '\0';
        return 1;
    }
    if (path_len >= sizeof(g_custom_lib_path)) return 0;
    char tmp[sizeof(g_custom_lib_path)];
    copy_slice_to_cstr(path, path_len, tmp, sizeof(tmp));
    if (strstr(tmp, "..") != NULL) return 0;
    memcpy(g_custom_lib_path, tmp, path_len + 1u);
    return 1;
}

int32_t mango_steam_is_native_library_loaded(void) {
    return (g_native_online && g_native.lib != NULL) ? 1 : 0;
}

int32_t mango_steam_init(uint32_t app_id, int32_t allow_offline) {
    if (g_initialized) {
        mango_steam_shutdown();
    } else {
        unload_native_steam(g_native_online != 0);
        reset_all_state();
    }

    MangoDynLib lib = try_open_steam_lib();
    if (lib) {
        g_native.lib = lib;
        bind_sym(lib, "SteamAPI_RestartAppIfNecessary", &g_native.restart_app, sizeof(g_native.restart_app));
        bind_sym(lib, "SteamAPI_InitFlat", &g_native.init_flat, sizeof(g_native.init_flat));
        bind_sym(lib, "SteamAPI_Init", &g_native.init_legacy, sizeof(g_native.init_legacy));
        bind_sym(lib, "SteamAPI_Shutdown", &g_native.shutdown, sizeof(g_native.shutdown));
        bind_sym(lib, "SteamAPI_RunCallbacks", &g_native.run_callbacks, sizeof(g_native.run_callbacks));

        bool ok = false;
        if (g_native.init_flat) {
            char err_buf[1024];
            err_buf[0] = '\0';
            ok = (g_native.init_flat(err_buf) == 0);
        } else if (g_native.init_legacy) {
            ok = g_native.init_legacy();
        }
        if (ok) {
            bind_native_interfaces(lib);
            g_initialized = 1;
            g_online = 1;
            g_native_online = 1;
            g_app_id = app_id;
            return 1;
        }
        unload_native_steam(false);
    }

    if (allow_offline == 0) return 0;
    g_initialized = 1;
    g_online = 0;
    g_native_online = 0;
    g_app_id = app_id;
    return 1;
}

void mango_steam_shutdown(void) {
    /* Cancel every tracked HAuthTicket handle cleanly */
    for (size_t i = 0u; i < MANGO_STEAM_MAX_AUTH_TICKETS; i++) {
        if (g_tickets[i].active) {
            if (g_native_online && g_native.user && g_native.user_cancel_ticket) {
                g_native.user_cancel_ticket(g_native.user, g_tickets[i].handle);
            }
            g_tickets[i].active = 0;
            g_tickets[i].handle = 0u;
        }
    }
    /* Leave active lobbies cleanly */
    if (g_lobbies) {
        for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
            if (g_lobbies[i].used && g_lobbies[i].joined) {
                if (g_native_online && g_native.mm && g_native.mm_leave_lobby) {
                    g_native.mm_leave_lobby(g_native.mm, g_lobbies[i].id);
                }
                g_lobbies[i].joined = 0;
            }
        }
    }
    if (g_input_init && g_native_online && g_native.input && g_native.input_shutdown) {
        (void)g_native.input_shutdown(g_native.input);
    }
    unload_native_steam(g_native_online != 0);
    reset_all_state();
}

int32_t mango_steam_is_initialized(void) { return g_initialized; }
int32_t mango_steam_is_online(void) { return g_online; }

int32_t mango_steam_restart_app_if_necessary(uint32_t app_id, int32_t is_packaged, int32_t is_smoke, int32_t allow_offline) {
    if (!is_packaged || is_smoke || allow_offline || app_id == 480u) return 0;
    if (g_native_online && g_native.restart_app) {
        return g_native.restart_app(app_id) ? 1 : 0;
    }
    MangoDynLib temp = try_open_steam_lib();
    if (!temp) return 0;
    SteamRestartFn fn = NULL;
    bind_sym(temp, "SteamAPI_RestartAppIfNecessary", &fn, sizeof(fn));
    int32_t res = (fn && fn(app_id)) ? 1 : 0;
    dyn_close(temp);
    return res;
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
    if (g_native_online && g_native.run_callbacks) {
        g_native.run_callbacks();
    }
    if (g_native_online && g_input_init && g_native.input && g_native.input_run_frame) {
        g_native.input_run_frame(g_native.input, false);
    }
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
    if (!g_initialized || g_cb_ready_count == 0u) return 0;
    MangoCallbackEvent ev = g_cb_ready[g_cb_ready_head];
    g_cb_ready_head = (g_cb_ready_head + 1u) % 128u;
    g_cb_ready_count--;
    if (out_cb_id && cb_len > 0u) *out_cb_id = ev.cb_id;
    if (out_reason && reason_len > 0u) *out_reason = ev.reason;
    if (out_lobby && lobby_cap > 0u) {
        memset(out_lobby, 0, lobby_cap);
        (void)write_cstr_out(ev.lobby, out_lobby, lobby_cap > 1u ? lobby_cap - 1u : 1u);
    }
    if (out_friend && friend_cap > 0u) {
        memset(out_friend, 0, friend_cap);
        (void)write_cstr_out(ev.friend_id, out_friend, friend_cap > 1u ? friend_cap - 1u : 1u);
    }
    return 1;
}

/* 2. ISteamApps */
uint32_t mango_steam_apps_build_id(void) {
    if (g_native_online && g_native.apps && g_native.apps_build_id) {
        int32_t id = g_native.apps_build_id(g_native.apps);
        return id > 0 ? (uint32_t)id : 0u;
    }
    return 0u;
}
int32_t mango_steam_apps_language(uint8_t *out_buf, size_t cap) {
    if (g_native_online && g_native.apps && g_native.apps_lang) {
        const char *s = g_native.apps_lang(g_native.apps);
        if (s && s[0] != '\0') return write_cstr_out(s, out_buf, cap);
    }
    return write_cstr_out("english", out_buf, cap);
}
int32_t mango_steam_apps_available_languages(uint8_t *out_buf, size_t cap) {
    if (g_native_online && g_native.apps && g_native.apps_avail_langs) {
        const char *s = g_native.apps_avail_langs(g_native.apps);
        if (s && s[0] != '\0') return write_cstr_out(s, out_buf, cap);
    }
    return write_cstr_out("english", out_buf, cap);
}
int32_t mango_steam_apps_beta_name(uint8_t *out_buf, size_t cap) { return write_cstr_out("", out_buf, cap); }
int32_t mango_steam_apps_is_subscribed(void) {
    if (g_native_online && g_native.apps && g_native.apps_subscribed) {
        return g_native.apps_subscribed(g_native.apps) ? 1 : 0;
    }
    return 0;
}
int32_t mango_steam_apps_is_low_violence(void) {
    if (g_native_online && g_native.apps && g_native.apps_low_violence) {
        return g_native.apps_low_violence(g_native.apps) ? 1 : 0;
    }
    return 0;
}
int32_t mango_steam_apps_is_dlc_installed(uint32_t dlc_app_id) {
    if (g_native_online && g_native.apps && g_native.apps_dlc_installed) {
        return g_native.apps_dlc_installed(g_native.apps, dlc_app_id) ? 1 : 0;
    }
    (void)dlc_app_id;
    return 0;
}

/* 3. ISteamUser */
int32_t mango_steam_user_get_steam_id(uint8_t *out_buf, size_t cap) {
    if (g_native_online && g_native.user && g_native.user_steam_id) {
        uint64_t sid = g_native.user_steam_id(g_native.user);
        char buf[32];
        snprintf(buf, sizeof(buf), "%llu", (unsigned long long)sid);
        return write_cstr_out(buf, out_buf, cap);
    }
    return write_cstr_out(g_online ? "76561198000000001" : "offline-local", out_buf, cap);
}

int32_t mango_steam_user_get_auth_ticket(const uint8_t *identity, size_t id_len, uint32_t *out_handle, size_t handle_len, uint8_t *out_hex, size_t hex_cap) {
    if (!g_initialized || g_native_online) return 0;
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
            if (g_native_online && g_native.user && g_native.user_cancel_ticket) {
                g_native.user_cancel_ticket(g_native.user, handle);
            }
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
int32_t mango_steam_cloud_enabled_account(void) {
    if (g_native_online && g_native.rs && g_native.rs_enabled_acct) {
        return g_native.rs_enabled_acct(g_native.rs) ? 1 : 0;
    }
    return g_cloud_acct;
}
int32_t mango_steam_cloud_enabled_app(void) {
    if (g_native_online && g_native.rs && g_native.rs_enabled_app) {
        return g_native.rs_enabled_app(g_native.rs) ? 1 : 0;
    }
    return g_cloud_app;
}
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
    if (!name || name_len == 0u || name_len >= 96u) return 0;
    if (data_len > 0u && !data) return 0;
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname) || data_len > MANGO_STEAM_MAX_CLOUD_DATA) return 0;
    if (g_native_online && g_native.rs && g_native.rs_write) {
        return g_native.rs_write(g_native.rs, cname, data, (int32_t)data_len) ? 1 : 0;
    }
    MangoCloudFile *cloud = ensure_cloud_store();
    if (!cloud) return 0;
    size_t slot = MANGO_STEAM_MAX_CLOUD_FILES;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (cloud[i].used && strcmp(cloud[i].name, cname) == 0) { slot = i; break; }
        if (!cloud[i].used && slot == MANGO_STEAM_MAX_CLOUD_FILES) slot = i;
    }
    if (slot == MANGO_STEAM_MAX_CLOUD_FILES) return 0;
    cloud[slot].used = 1;
    strncpy(cloud[slot].name, cname, sizeof(cloud[slot].name) - 1u);
    cloud[slot].name[sizeof(cloud[slot].name) - 1u] = '\0';
    if (data_len > 0u) memcpy(cloud[slot].data, data, data_len);
    cloud[slot].len = data_len;
    return 1;
}

int32_t mango_steam_cloud_file_exists(const uint8_t *name, size_t name_len) {
    if (!name || name_len == 0u || name_len >= 96u) return 0;
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return 0;
    if (g_native_online && g_native.rs && g_native.rs_exists) {
        return g_native.rs_exists(g_native.rs, cname) ? 1 : 0;
    }
    if (!g_cloud) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) return 1;
    }
    return 0;
}

int32_t mango_steam_cloud_file_read(const uint8_t *name, size_t name_len, uint8_t *out_buf, size_t cap) {
    if (!g_initialized) return -1;
    if (g_cloud_fail_read) { g_cloud_fail_read = 0; return -1; }
    if (!name || name_len == 0u || name_len >= 96u) return -1;
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return -1;
    if (g_native_online && g_native.rs && g_native.rs_read) {
        if (!out_buf || cap == 0u) return -1;
        int32_t max_read = cap > MANGO_STEAM_MAX_CLOUD_DATA ? (int32_t)MANGO_STEAM_MAX_CLOUD_DATA : (int32_t)cap;
        return g_native.rs_read(g_native.rs, cname, out_buf, max_read);
    }
    if (!g_cloud) return -1;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used && strcmp(g_cloud[i].name, cname) == 0) {
            return write_bytes_out(g_cloud[i].data, g_cloud[i].len, out_buf, cap);
        }
    }
    return -1;
}

int32_t mango_steam_cloud_file_delete(const uint8_t *name, size_t name_len) {
    if (!name || name_len == 0u || name_len >= 96u) return 0;
    char cname[96];
    copy_slice_to_cstr(name, name_len, cname, sizeof(cname));
    if (!is_safe_filename(cname)) return 0;
    if (g_native_online && g_native.rs && g_native.rs_delete) {
        return g_native.rs_delete(g_native.rs, cname) ? 1 : 0;
    }
    if (!g_cloud) return 0;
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
    if (g_native_online && g_native.rs && g_native.rs_count) {
        return g_native.rs_count(g_native.rs);
    }
    if (!g_cloud) return 0;
    int32_t c = 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_CLOUD_FILES; i++) {
        if (g_cloud[i].used) c++;
    }
    return c;
}

int32_t mango_steam_cloud_get_file_name_and_size(int32_t idx, uint8_t *out_name, size_t name_cap, uint32_t *out_size, size_t size_len) {
    if (idx < 0) return -1;
    if (g_native_online && g_native.rs && g_native.rs_name_and_size) {
        int32_t sz = 0;
        const char *nm = g_native.rs_name_and_size(g_native.rs, idx, &sz);
        if (!nm) return -1;
        if (out_size && size_len > 0u) *out_size = sz > 0 ? (uint32_t)sz : 0u;
        return write_cstr_out(nm, out_name, name_cap);
    }
    if (!g_cloud) return -1;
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
    if (g_native_online && g_native.input && g_native.input_init) {
        int32_t ok = g_native.input_init(g_native.input, true) ? 1 : 0;
        g_input_init = ok;
        return ok;
    }
    g_input_init = 1;
    return 1;
}
void mango_steam_input_shutdown(void) {
    if (g_input_init && g_native_online && g_native.input && g_native.input_shutdown) {
        (void)g_native.input_shutdown(g_native.input);
    }
    g_input_init = 0;
    g_last_vib_l = 0u;
    g_last_vib_r = 0u;
}
uint32_t mango_steam_input_get_connected_count(void) {
    if (g_input_init && g_native_online && g_native.input && g_native.input_get_connected) {
        uint64_t handles[16];
        int32_t n = g_native.input_get_connected(g_native.input, handles);
        if (n <= 0) return 0u;
        return n > 16 ? 16u : (uint32_t)n;
    }
    uint32_t c = 0u;
    for (int i = 0; i < 4; i++) if (g_controllers[i] > 0) c++;
    return c;
}
int32_t mango_steam_input_get_controller_type(uint32_t idx) {
    if (idx >= 16u) return 0;
    if (g_input_init && g_native_online && g_native.input && g_native.input_get_connected && g_native.input_get_type) {
        uint64_t handles[16];
        int32_t n = g_native.input_get_connected(g_native.input, handles);
        if (n > 0 && idx < (uint32_t)n) {
            return g_native.input_get_type(g_native.input, handles[idx]);
        }
        return 0;
    }
    if (idx >= 4u) return 0;
    if (g_controllers[idx] > 0) return g_controllers[idx];
    if (idx == 0u && g_is_steam_deck) return 1;
    return 0;
}
void mango_steam_input_set_mock_controller(uint32_t idx, int32_t kind) {
    if (idx < 4u && kind >= 0 && kind <= 7) g_controllers[idx] = kind;
}
int32_t mango_steam_input_trigger_vibration(uint32_t idx, uint32_t left_u16, uint32_t right_u16) {
    if (!g_input_init || idx >= 16u) return 0;
    uint32_t l = left_u16 > 65535u ? 65535u : left_u16;
    uint32_t r = right_u16 > 65535u ? 65535u : right_u16;
    if (g_native_online && g_native.input && g_native.input_get_connected && g_native.input_vibrate) {
        uint64_t handles[16];
        int32_t n = g_native.input_get_connected(g_native.input, handles);
        if (n <= 0 || idx >= (uint32_t)n) return 0;
        g_native.input_vibrate(g_native.input, handles[idx], (uint16_t)l, (uint16_t)r);
        g_last_vib_l = l;
        g_last_vib_r = r;
        return 1;
    }
    if (idx >= 4u || g_controllers[idx] <= 0) return 0;
    g_last_vib_l = l;
    g_last_vib_r = r;
    return 1;
}
uint32_t mango_steam_input_last_vibration_left(void) { return g_last_vib_l; }
uint32_t mango_steam_input_last_vibration_right(void) { return g_last_vib_r; }

/* 6. ISteamFriends + Overlay + Rich Presence */
int32_t mango_steam_friends_persona_name(uint8_t *out_buf, size_t cap) {
    if (g_native_online && g_native.friends && g_native.friends_name) {
        const char *s = g_native.friends_name(g_native.friends);
        if (s && s[0] != '\0') return write_cstr_out(s, out_buf, cap);
    }
    return write_cstr_out(g_online ? "Mango Creator" : "Local Creator", out_buf, cap);
}
int32_t mango_steam_friends_steam_level(void) {
    if (g_native_online && g_native.friends && g_native.friends_level) {
        return g_native.friends_level(g_native.friends);
    }
    return g_online ? 12 : 0;
}

int32_t mango_steam_friends_set_rich_presence(const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len) {
    if (!g_initialized) return 0;
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    if (!is_allowed_rp_key(ck)) return 0;
    char cv[256];
    copy_slice_to_cstr(val, val_len, cv, sizeof(cv));
    if (g_native_online && g_native.friends && g_native.friends_set_rp) {
        (void)g_native.friends_set_rp(g_native.friends, ck, cv);
    }
    size_t slot = MANGO_STEAM_MAX_RICH_PRESENCE;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_RICH_PRESENCE; i++) {
        if (g_rp[i].used && strcmp(g_rp[i].key, ck) == 0) { slot = i; break; }
        if (!g_rp[i].used && slot == MANGO_STEAM_MAX_RICH_PRESENCE) slot = i;
    }
    if (slot == MANGO_STEAM_MAX_RICH_PRESENCE) return 0;
    g_rp[slot].used = 1;
    strncpy(g_rp[slot].key, ck, sizeof(g_rp[slot].key) - 1u);
    g_rp[slot].key[sizeof(g_rp[slot].key) - 1u] = '\0';
    strncpy(g_rp[slot].val, cv, sizeof(g_rp[slot].val) - 1u);
    g_rp[slot].val[sizeof(g_rp[slot].val) - 1u] = '\0';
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
    if (g_native_online && g_native.friends && g_native.friends_clear_rp) {
        g_native.friends_clear_rp(g_native.friends);
    }
    memset(g_rp, 0, sizeof(g_rp));
}

int32_t mango_steam_overlay_activate(int32_t target_id, const uint8_t *arg, size_t arg_len) {
    if (!g_initialized || target_id < 0 || target_id > 10) return 0;
    if (target_id == 8 && (!arg || arg_len == 0u)) return 0;
    if (g_native_online && g_native.friends) {
        if (target_id == 8 && g_native.friends_overlay_web) {
            char url[512];
            copy_slice_to_cstr(arg, arg_len, url, sizeof(url));
            if (strncmp(url, "https://", 8u) != 0 && strncmp(url, "http://", 7u) != 0) return 0;
            g_native.friends_overlay_web(g_native.friends, url, 0);
        } else if (target_id == 9 && g_native.friends_overlay_web) {
            g_native.friends_overlay_web(g_native.friends, "https://steamcommunity.com/sharedfiles/workshoplegalagreement", 0);
        } else if (g_native.friends_overlay) {
            static const char *const kDialogs[11] = {
                "friends", "community", "players", "settings", "officialgamegroup",
                "stats", "achievements", "lobbyinvite", "friends", "community", "friends",
            };
            g_native.friends_overlay(g_native.friends, kDialogs[target_id]);
        }
    }
    g_overlay_last_target = target_id;
    return 1;
}

int32_t mango_steam_overlay_activate_invite(uint64_t lobby_id) {
    if (!g_initialized || lobby_id == 0ULL) return 0;
    if (g_native_online && g_native.friends && g_native.friends_overlay_invite) {
        g_native.friends_overlay_invite(g_native.friends, lobby_id);
    }
    g_overlay_last_target = 0;
    return 1;
}

int32_t mango_steam_overlay_last_target(void) { return g_overlay_last_target; }

/* 7. ISteamMatchmaking (Share Lobbies) */
static MangoLobby *find_lobby(uint64_t id) {
    if (!g_lobbies) return NULL;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
        if (g_lobbies[i].used && g_lobbies[i].id == id) return &g_lobbies[i];
    }
    return NULL;
}

int32_t mango_steam_lobby_create(int32_t max_members, uint64_t *out_lobby_id, size_t lobby_id_len) {
    if (!g_initialized || g_native_online || max_members < 1 || max_members > 8) return 0;
    MangoLobby *lobbies = ensure_lobby_store();
    if (!lobbies) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_LOBBIES; i++) {
        if (!lobbies[i].used) {
            memset(&lobbies[i], 0, sizeof(lobbies[i]));
            lobbies[i].used = 1;
            lobbies[i].joined = 1;
            lobbies[i].max_members = max_members;
            lobbies[i].id = g_next_lobby_id++;
            if (out_lobby_id && lobby_id_len > 0u) *out_lobby_id = lobbies[i].id;
            char conn[64];
            snprintf(conn, sizeof(conn), "+connect_lobby %llu", (unsigned long long)lobbies[i].id);
            (void)mango_steam_friends_set_rich_presence((const uint8_t *)"connect", 7u, (const uint8_t *)conn, strlen(conn));
            return 1;
        }
    }
    return 0;
}

int32_t mango_steam_lobby_set_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len) {
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    if (strcmp(ck, "shareCode") == 0 && val_len > MANGO_STEAM_MAX_SHARE_CODE) return 0;
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) {
        if (g_native_online && g_native.mm && g_native.mm_set_lobby_data && lobby_id != 0ULL) {
            char cv[MANGO_STEAM_MAX_SHARE_CODE + 1u];
            copy_slice_to_cstr(val, val_len, cv, sizeof(cv));
            return g_native.mm_set_lobby_data(g_native.mm, lobby_id, ck, cv) ? 1 : 0;
        }
        return 0;
    }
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
    if (g_native_online && g_native.mm && g_native.mm_set_lobby_data) {
        (void)g_native.mm_set_lobby_data(g_native.mm, lobby_id, ck, lb->data[slot].val);
    }
    return 1;
}

int32_t mango_steam_lobby_get_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, uint8_t *out_buf, size_t cap) {
    char ck[48];
    copy_slice_to_cstr(key, key_len, ck, sizeof(ck));
    if (g_native_online) {
        if (g_native.mm && g_native.mm_get_lobby_data) {
            const char *s = g_native.mm_get_lobby_data(g_native.mm, lobby_id, ck);
            if (s && s[0] != '\0') return write_cstr_out(s, out_buf, cap);
        }
        return 0;
    }
    MangoLobby *lb = find_lobby(lobby_id);
    if (!lb) return 0;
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
    if (g_native_online && g_native.mm && g_native.mm_leave_lobby && lobby_id != 0ULL) {
        g_native.mm_leave_lobby(g_native.mm, lobby_id);
    }
    if (!lb) return 0;
    memset(lb, 0, sizeof(*lb));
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
    if (g_native_online && g_native.stats && g_native.stats_get_i32) {
        int32_t v = g_stats[idx];
        if (!g_native.stats_get_i32(g_native.stats, cn, &v)) return 0;
        g_stats[idx] = v;
        if (out_val && val_len > 0u) *out_val = v;
        return 1;
    }
    if (out_val && val_len > 0u) *out_val = g_stats[idx];
    return 1;
}

int32_t mango_steam_stats_set_i32(const uint8_t *name, size_t name_len, int32_t val) {
    char cn[64];
    copy_slice_to_cstr(name, name_len, cn, sizeof(cn));
    int idx = find_stat_idx(cn);
    if (idx < 0 || val < 0) return 0;
    if (g_native_online && g_native.stats && g_native.stats_set_i32) {
        if (!g_native.stats_set_i32(g_native.stats, cn, val)) return 0;
    }
    g_stats[idx] = val;
    return 1;
}

int32_t mango_steam_stats_store(void) {
    if (!g_initialized) return 0;
    if (g_native_online && g_native.stats && g_native.stats_store) {
        if (!g_native.stats_store(g_native.stats)) return 0;
    }
    g_stats_store_count++;
    return 1;
}

uint32_t mango_steam_stats_store_count(void) { return g_stats_store_count; }

/* 9. ISteamUserStats (20 Achievements) */
int32_t mango_steam_ach_get(const uint8_t *id, size_t id_len) {
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    if (idx < 0) return 0;
    if (g_native_online && g_native.stats && g_native.stats_get_ach) {
        bool achieved = false;
        if (g_native.stats_get_ach(g_native.stats, cid, &achieved)) {
            g_achs[idx] = achieved ? 1 : 0;
        }
    }
    return g_achs[idx];
}

int32_t mango_steam_ach_set(const uint8_t *id, size_t id_len) {
    if (!g_initialized) return 0;
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    if (idx < 0) return 0;
    if (g_native_online && g_native.stats && g_native.stats_set_ach) {
        if (!g_native.stats_set_ach(g_native.stats, cid)) return 0;
    }
    g_achs[idx] = 1;
    return 1;
}

int32_t mango_steam_ach_clear(const uint8_t *id, size_t id_len) {
    char cid[64];
    copy_slice_to_cstr(id, id_len, cid, sizeof(cid));
    int idx = find_ach_idx(cid);
    if (idx < 0) return 0;
    if (g_native_online && g_native.stats && g_native.stats_clear_ach) {
        if (!g_native.stats_clear_ach(g_native.stats, cid)) return 0;
    }
    g_achs[idx] = 0;
    return 1;
}

uint32_t mango_steam_ach_unlocked_count(void) {
    uint32_t c = 0u;
    for (int i = 0; i < 20; i++) if (g_achs[i]) c++;
    return c;
}

/* 10. ISteamUtils + Deck OSK */
int32_t mango_steam_utils_is_steam_deck(void) {
    if (g_native_online && g_native.utils && g_native.utils_is_deck) {
        return g_native.utils_is_deck(g_native.utils) ? 1 : 0;
    }
    return g_is_steam_deck;
}
void mango_steam_utils_set_mock_steam_deck(int32_t on) { g_is_steam_deck = on ? 1 : 0; }
uint64_t mango_steam_utils_server_real_time(void) {
    if (g_native_online && g_native.utils && g_native.utils_server_time) {
        return (uint64_t)g_native.utils_server_time(g_native.utils);
    }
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
    if (!g_initialized || g_native_online) return -1;
    int32_t clamped = max_chars;
    if (clamped < 1) clamped = 1;
    if (clamped > MANGO_STEAM_MAX_OSK_CHARS) clamped = MANGO_STEAM_MAX_OSK_CHARS;
    g_last_osk_max_chars = clamped;
    size_t limit = (size_t)clamped < cap ? (size_t)clamped : cap;
    size_t n = existing_len < limit ? existing_len : limit;
    if (!out_buf || cap == 0u || (n > 0u && !existing)) return 0;
    if (n > 0u) memcpy(out_buf, existing, n);
    return (int32_t)n;
}

int32_t mango_steam_utils_last_osk_max_chars(void) { return g_last_osk_max_chars; }

int32_t mango_steam_utils_show_floating_osk(int32_t mode, int32_t x, int32_t y, int32_t w, int32_t h) {
    if (!g_initialized || mode < 0 || mode > 3 || w < 1 || h < 1) return 0;
    if (g_native_online && g_native.utils && g_native.utils_floating_osk) {
        if (!g_native.utils_floating_osk(g_native.utils, mode, x, y, w, h)) return 0;
    } else {
        (void)x;
        (void)y;
    }
    g_last_floating_osk_mode = mode;
    return 1;
}

int32_t mango_steam_utils_last_floating_osk_mode(void) { return g_last_floating_osk_mode; }

/* 11. ISteamUGC (Workshop) */
static MangoWorkshopItem *find_ugc(uint64_t id) {
    if (!g_ugc) return NULL;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (g_ugc[i].used && g_ugc[i].id == id) return &g_ugc[i];
    }
    return NULL;
}

static void fputs_json_escaped(FILE *fp, const char *s) {
    if (!s) return;
    for (const unsigned char *p = (const unsigned char *)s; *p != '\0'; p++) {
        switch (*p) {
            case '"':  fputs("\\\"", fp); break;
            case '\\': fputs("\\\\", fp); break;
            case '\b': fputs("\\b", fp);  break;
            case '\f': fputs("\\f", fp);  break;
            case '\n': fputs("\\n", fp);  break;
            case '\r': fputs("\\r", fp);  break;
            case '\t': fputs("\\t", fp);  break;
            default:
                if (*p < 0x20u) {
                    fprintf(fp, "\\u%04x", (unsigned int)*p);
                } else {
                    fputc((int)*p, fp);
                }
                break;
        }
    }
}

static void persist_ugc_index_if_configured(void) {
    if (!g_ugc || g_ugc_dir[0] == '\0') return;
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
        fprintf(fp, "{\"id\":\"%llu\",\"title\":\"", (unsigned long long)g_ugc[i].id);
        fputs_json_escaped(fp, g_ugc[i].title);
        fprintf(fp, "\",\"visibility\":%d,\"votesUp\":%d,\"subscribed\":%s}",
            g_ugc[i].visibility,
            g_ugc[i].votes_up,
            g_ugc[i].subscribed ? "true" : "false");
    }
    fputs("]\n", fp);
    if (fclose(fp) == 0) {
        if (rename(tmp_path, dst_path) != 0) {
            (void)remove(tmp_path);
        }
    } else {
        (void)remove(tmp_path);
    }
}

void mango_steam_ugc_set_needs_legal_agreement(int32_t needs_agree) {
    g_ugc_needs_legal = needs_agree ? 1 : 0;
}

int32_t mango_steam_ugc_set_dir(const uint8_t *dir, size_t dir_len) {
    char buf[256];
    if (dir_len >= sizeof(buf)) return 0;
    copy_slice_to_cstr(dir, dir_len, buf, sizeof(buf));
    if (strstr(buf, "..") != NULL) return 0;
    strncpy(g_ugc_dir, buf, sizeof(g_ugc_dir) - 1u);
    g_ugc_dir[sizeof(g_ugc_dir) - 1u] = '\0';
    return 1;
}

int32_t mango_steam_ugc_create_item(uint64_t *out_file_id, size_t file_id_len) {
    if (!g_initialized || g_native_online) return 0;
    MangoWorkshopItem *ugc = ensure_ugc_store();
    if (!ugc) return 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (!ugc[i].used) {
            memset(&ugc[i], 0, sizeof(ugc[i]));
            ugc[i].used = 1;
            ugc[i].id = g_next_ugc_id++;
            ugc[i].updated_seq = g_ugc_seq++;
            if (out_file_id && file_id_len > 0u) *out_file_id = ugc[i].id;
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
    if (!g_initialized || g_native_online) return 0;
    if (visibility < 0 || visibility > 3) return 0;
    if (content_len > 0u && !content) return 0;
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
    if (content_len > 0u) {
        if (content_len > it->content_cap) {
            uint8_t *nb = (uint8_t *)realloc(it->content, content_len);
            if (!nb) return 0;
            it->content = nb;
            it->content_cap = content_len;
        }
        memcpy(it->content, content, content_len);
    }
    it->content_len = content_len;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_query_count(int32_t sort_mode) {
    (void)sort_mode;
    if (g_native_online || !g_ugc) return 0;
    int32_t c = 0;
    for (size_t i = 0u; i < MANGO_STEAM_MAX_WORKSHOP_ITEMS; i++) {
        if (g_ugc[i].used && g_ugc[i].title[0] != '\0') c++;
    }
    return c;
}

int32_t mango_steam_ugc_get_item_title(uint64_t file_id, uint8_t *out_buf, size_t cap) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    return write_cstr_out(it->title, out_buf, cap);
}

int32_t mango_steam_ugc_read_item_content(uint64_t file_id, uint8_t *out_buf, size_t cap) {
    if (g_native_online) return -1;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return -1;
    return write_bytes_out(it->content, it->content_len, out_buf, cap);
}

int32_t mango_steam_ugc_subscribe(uint64_t file_id) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    it->subscribed = 1;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_unsubscribe(uint64_t file_id) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    it->subscribed = 0;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_vote(uint64_t file_id, int32_t vote_up) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    if (vote_up) it->votes_up++;
    else if (it->votes_up > 0) it->votes_up--;
    persist_ugc_index_if_configured();
    return 1;
}

int32_t mango_steam_ugc_get_item_state(uint64_t file_id) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    if (!it) return 0;
    int32_t flags = 0;
    if (it->subscribed) flags |= 1;
    if (it->content_len > 0u) flags |= 4;
    return flags;
}

int32_t mango_steam_ugc_get_votes(uint64_t file_id) {
    if (g_native_online) return 0;
    MangoWorkshopItem *it = find_ugc(file_id);
    return it ? it->votes_up : 0;
}
