/* minimal subset of libc functions we use */
#include <stddef.h>

void *tguy_wasm_alloc(size_t n);
void tguy_wasm_free(void *ptr);

void *malloc(size_t n) { return tguy_wasm_alloc(n); }

void free(void *ptr) { tguy_wasm_free(ptr); }

size_t strlen(const char *s) {
    const char *p = s;
    while (*s) ++s;
    return (size_t) (s - p);
}
