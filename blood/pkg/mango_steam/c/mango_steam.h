#ifndef MANGO_STEAM_H
#define MANGO_STEAM_H

#include <stddef.h>
#include <stdint.h>

#define MANGO_STEAM_MAX_CALLBACKS_PER_FRAME 64u
#define MANGO_STEAM_MAX_AUTH_TICKETS 16u
#define MANGO_STEAM_MAX_CLOUD_FILES 16u
#define MANGO_STEAM_MAX_CLOUD_DATA 65536u
#define MANGO_STEAM_MAX_RICH_PRESENCE 16u
#define MANGO_STEAM_MAX_LOBBIES 8u
#define MANGO_STEAM_MAX_LOBBY_KEYS 8u
#define MANGO_STEAM_MAX_SHARE_CODE 4000u
#define MANGO_STEAM_MAX_OSK_CHARS 2048
#define MANGO_STEAM_MAX_WORKSHOP_BYTES (2u * 1024u * 1024u)
#define MANGO_STEAM_MAX_WORKSHOP_ITEMS 32u
#define MANGO_STEAM_MAX_WORKSHOP_MEM_CONTENT MANGO_STEAM_MAX_WORKSHOP_BYTES

/* 1. Lifecycle & Manual Dispatch */
int32_t mango_steam_set_library_path(const uint8_t *path, size_t path_len);
int32_t mango_steam_is_native_library_loaded(void);
int32_t mango_steam_init(uint32_t app_id, int32_t allow_offline);
void mango_steam_shutdown(void);
int32_t mango_steam_is_initialized(void);
int32_t mango_steam_is_online(void);
int32_t mango_steam_restart_app_if_necessary(uint32_t app_id, int32_t is_packaged, int32_t is_smoke, int32_t allow_offline);
uint32_t mango_steam_get_app_id(void);
int32_t mango_steam_push_mock_callback(int32_t cb_id, int32_t reason, const uint8_t *lobby, size_t lobby_len, const uint8_t *friend_id, size_t friend_len);
uint32_t mango_steam_run_frame(void);
int32_t mango_steam_poll_event(int32_t *out_cb_id, size_t cb_len, int32_t *out_reason, size_t reason_len, uint8_t *out_lobby, size_t lobby_cap, uint8_t *out_friend, size_t friend_cap);

/* 2. ISteamApps */
uint32_t mango_steam_apps_build_id(void);
int32_t mango_steam_apps_language(uint8_t *out_buf, size_t cap);
int32_t mango_steam_apps_available_languages(uint8_t *out_buf, size_t cap);
int32_t mango_steam_apps_beta_name(uint8_t *out_buf, size_t cap);
int32_t mango_steam_apps_is_subscribed(void);
int32_t mango_steam_apps_is_low_violence(void);
int32_t mango_steam_apps_is_dlc_installed(uint32_t dlc_app_id);

/* 3. ISteamUser (tracked HAuthTicket handles) */
int32_t mango_steam_user_get_steam_id(uint8_t *out_buf, size_t cap);
int32_t mango_steam_user_get_auth_ticket(const uint8_t *identity, size_t id_len, uint32_t *out_handle, size_t handle_len, uint8_t *out_hex, size_t hex_cap);
int32_t mango_steam_user_cancel_auth_ticket(uint32_t handle);
uint32_t mango_steam_user_active_auth_ticket_count(void);

/* 4. ISteamRemoteStorage (Cloud) */
int32_t mango_steam_cloud_enabled_account(void);
int32_t mango_steam_cloud_enabled_app(void);
void mango_steam_cloud_set_mock_enabled(int32_t account_on, int32_t app_on);
void mango_steam_cloud_inject_fault(int32_t fail_next_write, int32_t fail_next_read);
int32_t mango_steam_cloud_file_write(const uint8_t *name, size_t name_len, const uint8_t *data, size_t data_len);
int32_t mango_steam_cloud_file_exists(const uint8_t *name, size_t name_len);
int32_t mango_steam_cloud_file_read(const uint8_t *name, size_t name_len, uint8_t *out_buf, size_t cap);
int32_t mango_steam_cloud_file_delete(const uint8_t *name, size_t name_len);
int32_t mango_steam_cloud_get_file_count(void);
int32_t mango_steam_cloud_get_file_name_and_size(int32_t idx, uint8_t *out_name, size_t name_cap, uint32_t *out_size, size_t size_len);

/* 5. ISteamInput */
int32_t mango_steam_input_init(void);
void mango_steam_input_shutdown(void);
uint32_t mango_steam_input_get_connected_count(void);
int32_t mango_steam_input_get_controller_type(uint32_t idx);
void mango_steam_input_set_mock_controller(uint32_t idx, int32_t kind);
int32_t mango_steam_input_trigger_vibration(uint32_t idx, uint32_t left_u16, uint32_t right_u16);
uint32_t mango_steam_input_last_vibration_left(void);
uint32_t mango_steam_input_last_vibration_right(void);

/* 6. ISteamFriends + Overlay + Rich Presence */
int32_t mango_steam_friends_persona_name(uint8_t *out_buf, size_t cap);
int32_t mango_steam_friends_steam_level(void);
int32_t mango_steam_friends_set_rich_presence(const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len);
int32_t mango_steam_friends_get_rich_presence(const uint8_t *key, size_t key_len, uint8_t *out_buf, size_t cap);
void mango_steam_friends_clear_rich_presence(void);
int32_t mango_steam_overlay_activate(int32_t target_id, const uint8_t *arg, size_t arg_len);
int32_t mango_steam_overlay_activate_invite(uint64_t lobby_id);
int32_t mango_steam_overlay_last_target(void);

/* 7. ISteamMatchmaking (Share Lobbies) */
int32_t mango_steam_lobby_create(int32_t max_members, uint64_t *out_lobby_id, size_t lobby_id_len);
int32_t mango_steam_lobby_set_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, const uint8_t *val, size_t val_len);
int32_t mango_steam_lobby_get_data(uint64_t lobby_id, const uint8_t *key, size_t key_len, uint8_t *out_buf, size_t cap);
int32_t mango_steam_lobby_join(uint64_t lobby_id);
int32_t mango_steam_lobby_leave(uint64_t lobby_id);
int32_t mango_steam_lobby_parse_connect_arg(const uint8_t *arg, size_t arg_len, uint64_t *out_lobby_id, size_t lobby_id_len);

/* 8. ISteamUserStats (11 Canonical Stats) */
int32_t mango_steam_stats_get_i32(const uint8_t *name, size_t name_len, int32_t *out_val, size_t val_len);
int32_t mango_steam_stats_set_i32(const uint8_t *name, size_t name_len, int32_t val);
int32_t mango_steam_stats_store(void);
uint32_t mango_steam_stats_store_count(void);

/* 9. ISteamUserStats (20 Canonical Achievements) */
int32_t mango_steam_ach_get(const uint8_t *id, size_t id_len);
int32_t mango_steam_ach_set(const uint8_t *id, size_t id_len);
int32_t mango_steam_ach_clear(const uint8_t *id, size_t id_len);
uint32_t mango_steam_ach_unlocked_count(void);

/* 10. ISteamUtils + Deck OSK */
int32_t mango_steam_utils_is_steam_deck(void);
void mango_steam_utils_set_mock_steam_deck(int32_t on);
uint64_t mango_steam_utils_server_real_time(void);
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
);
int32_t mango_steam_utils_last_osk_max_chars(void);
int32_t mango_steam_utils_show_floating_osk(int32_t mode, int32_t x, int32_t y, int32_t w, int32_t h);
int32_t mango_steam_utils_last_floating_osk_mode(void);

/* 11. ISteamUGC (Workshop) */
void mango_steam_ugc_set_needs_legal_agreement(int32_t needs_agree);
int32_t mango_steam_ugc_set_dir(const uint8_t *dir, size_t dir_len);
int32_t mango_steam_ugc_create_item(uint64_t *out_file_id, size_t file_id_len);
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
);
int32_t mango_steam_ugc_query_count(int32_t sort_mode);
int32_t mango_steam_ugc_get_item_title(uint64_t file_id, uint8_t *out_buf, size_t cap);
int32_t mango_steam_ugc_read_item_content(uint64_t file_id, uint8_t *out_buf, size_t cap);
int32_t mango_steam_ugc_subscribe(uint64_t file_id);
int32_t mango_steam_ugc_unsubscribe(uint64_t file_id);
int32_t mango_steam_ugc_vote(uint64_t file_id, int32_t vote_up);
int32_t mango_steam_ugc_get_item_state(uint64_t file_id);
int32_t mango_steam_ugc_get_votes(uint64_t file_id);

#endif
