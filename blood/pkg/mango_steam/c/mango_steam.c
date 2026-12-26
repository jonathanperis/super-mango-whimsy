#include "mango_steam.h"

static int32_t g_initialized = 0;
static int32_t g_online = 0;
static uint32_t g_app_id = 0u;

int32_t mango_steam_init(uint32_t app_id, int32_t allow_offline) {
    if (allow_offline == 0) {
        g_initialized = 0;
        g_online = 0;
        g_app_id = 0u;
        return 0;
    }
    g_initialized = 1;
    g_online = 0;
    g_app_id = app_id;
    return 1;
}

void mango_steam_shutdown(void) {
    g_initialized = 0;
    g_online = 0;
    g_app_id = 0u;
}

int32_t mango_steam_is_initialized(void) {
    return g_initialized;
}

int32_t mango_steam_is_online(void) {
    return g_online;
}

uint32_t mango_steam_run_frame(void) {
    if (!g_initialized) {
        return 0u;
    }
    return 0u;
}

uint32_t mango_steam_get_app_id(void) {
    return g_app_id;
}
