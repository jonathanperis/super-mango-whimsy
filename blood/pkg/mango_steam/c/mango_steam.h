#ifndef MANGO_STEAM_H
#define MANGO_STEAM_H

#include <stdint.h>

int32_t mango_steam_init(uint32_t app_id, int32_t allow_offline);
void mango_steam_shutdown(void);
int32_t mango_steam_is_initialized(void);
int32_t mango_steam_is_online(void);
uint32_t mango_steam_run_frame(void);
uint32_t mango_steam_get_app_id(void);

#endif
