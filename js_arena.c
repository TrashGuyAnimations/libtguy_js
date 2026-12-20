/* minimal allocator */
#include <stddef.h>

#ifndef TGUY_WASM_ARENA_BYTES
#define TGUY_WASM_ARENA_BYTES (256u * 1024u)
#endif

#define TGUY_WASM_SCRATCH 64u

#define TGUY_WASM_ALIGMENT 16u

static unsigned char tguy_wasm_arena[TGUY_WASM_ARENA_BYTES] __attribute__((aligned(TGUY_WASM_ALIGMENT)));

void *tguy_wasm_arena_base(void) { return tguy_wasm_arena; }

typedef struct tguy_wasm_block {
    struct tguy_wasm_block *next;
    size_t size; /* header + block */
} tguy_wasm_block;

static tguy_wasm_block *tguy_wasm_free_list;

#define TGUY_JS_ALIGN(n) (((n) + (TGUY_WASM_ALIGMENT - 1)) & ~(size_t) (TGUY_WASM_ALIGMENT - 1))

static void tguy_wasm_arena_init(void) {
    tguy_wasm_block *b = (tguy_wasm_block *) (tguy_wasm_arena + TGUY_WASM_SCRATCH);
    b->next = NULL;
    b->size = sizeof(tguy_wasm_arena) - TGUY_WASM_SCRATCH;
    tguy_wasm_free_list = b;
}

void *tguy_wasm_alloc(size_t n) {
    size_t need = TGUY_JS_ALIGN(n) + sizeof(tguy_wasm_block);
    tguy_wasm_block *prev = NULL, *cur = tguy_wasm_free_list;

    if (cur == NULL) {
        tguy_wasm_arena_init();
        cur = tguy_wasm_free_list;
    }

    for (; cur != NULL; prev = cur, cur = cur->next) {
        if (cur->size < need) continue;

        /* check if we can split this block into another valid block for at least alloc(1) */
        if (cur->size >= need + sizeof(tguy_wasm_block) + TGUY_WASM_ALIGMENT) {
            tguy_wasm_block *rest = (tguy_wasm_block *) ((char *) cur + need);
            rest->next = cur->next;
            rest->size = cur->size - need;
            cur->size = need;
            if (prev) prev->next = rest;
            else tguy_wasm_free_list = rest;
        } else if (prev) { /* otherwise we give away entire curr block, so prev should point at next valid block */
            prev->next = cur->next;
        } else {
            tguy_wasm_free_list = cur->next;
        }
        return (char *) cur + sizeof(tguy_wasm_block);
    }
    return NULL;
}

void tguy_wasm_free(void *ptr) {
    if (ptr == NULL) return;
    tguy_wasm_block *b = (tguy_wasm_block *) ((char *) ptr - sizeof(tguy_wasm_block));
    tguy_wasm_block *prev = NULL, *cur = tguy_wasm_free_list;

    while (cur != NULL && cur < b) {
        prev = cur;
        cur = cur->next;
    }
    b->next = cur;
    if (prev) prev->next = b;
    else tguy_wasm_free_list = b;

    if (cur != NULL && (char *) b + b->size == (char *) cur) {
        b->size += cur->size;
        b->next = cur->next;
    }
    if (prev != NULL && (char *) prev + prev->size == (char *) b) {
        prev->size += b->size;
        prev->next = b->next;
    }
}
