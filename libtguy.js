(function () {
    const TGUY_WASM_VER_MAJOR = 0;
    const TGUY_WASM_VER_MINOR = 2;
    const TGUY_WASM_VER_PATCH = 1;

    const textEncoder = new TextEncoder();
    const textDecoder = new TextDecoder();

    const POINTER_IS_64 = POINTER_SIZE === 8;
    const toPtr = POINTER_IS_64 ? (value) => BigInt(value) : (value) => value;
    const fromPtr = POINTER_IS_64 ? (value) => Number(value) : (value) => value;
    const readPtr = (offset) => POINTER_IS_64
        ? Number(HEAPU64[offset / 8])
        : HEAPU32[offset / 4];
    const writePtr = (offset, value) => {
        if (POINTER_IS_64) HEAPU64[offset / 8] = BigInt(value);
        else HEAPU32[offset / 4] = value;
    };
    const readU32 = (offset) => HEAPU32[offset / 4];

    const writeCString = (ptr, bytes) => {
        HEAPU8.set(bytes, ptr);
        HEAPU8[ptr + bytes.length] = 0;
    };
    const decodeUtf8 = (ptr, len) => textDecoder.decode(HEAPU8.subarray(ptr, ptr + len));
    const readCString = (ptr) => {
        if (!ptr) return '';
        let end = ptr;
        while (HEAPU8[end]) ++end;
        return decodeUtf8(ptr, end - ptr);
    };

    /* Call exports through Emscripten's module-local wasmExports object so Closure
     * can drop the unused per-function local copies from assignWasmExports. */

    const stackAllocCString = (str) => {
        if (str == null || str === 0) return 0;
        const bytes = textEncoder.encode(str);
        const ptr = stackAlloc(bytes.length + 1);
        writeCString(ptr, bytes);
        return ptr;
    };

    class TGuy {
        /**
         * @param {string|Array<string>} text
         * @param {number=} spacing
         * @param {?string=} space
         * @param {?string=} can
         * @param {?string=} right
         * @param {?string=} left
         * @throws {RangeError|TypeError}
         */
        constructor(text, spacing = 4, space = null, can = null, right = null, left = null) {
            /** @type {string|Array<string>} */
            this.text = text;
            /** @type {number|null} */
            this.tgobj = null;
            /** @type {number} */
            this.nframes = 0;
            /** @type {number} */
            this.frame = 0;
            /** @type {?number} */
            let stack = null;

            if (text.length === 0) {
                /* in case empty array is passed */
                text = '';
            }

            if (Array.isArray(text)) {
                stack = stackSave();
                if (!text.every(s => typeof s === 'string')) {
                    throw TypeError('text must only contain strings');
                }

                /* this allocated block of memory is in form of
                struct {
                    char *arr[text.length];
                    char str_mem[strings_size_bytes];
                } */
                const encoded = text.map(s => textEncoder.encode(s));
                const carr_size_bytes = text.length * POINTER_SIZE;
                const strings_size_bytes = encoded.reduce((acc, val) => acc + val.length + 1, 0);
                /* allocate array of char * + memory for storing strings including nul terminators */
                let arr_mem = stackAlloc(carr_size_bytes + strings_size_bytes);
                let str_mem = arr_mem + carr_size_bytes;
                encoded.forEach((bytes, i) => {
                    /* point arr to memory of str_mem, where we write current string */
                    writePtr(arr_mem + (i * POINTER_SIZE), str_mem);
                    writeCString(str_mem, bytes);
                    str_mem += bytes.length + 1;
                });

                this.tgobj = fromPtr(wasmExports['tguy_from_cstr_arr_ex'](
                    toPtr(arr_mem), toPtr(text.length), spacing,
                    toPtr(stackAllocCString(space)), toPtr(-1),
                    toPtr(stackAllocCString(can)), toPtr(-1),
                    toPtr(stackAllocCString(right)), toPtr(-1),
                    toPtr(stackAllocCString(left)), toPtr(-1)
                ));
            } else if (typeof text === 'string') {
                stack = stackSave();
                const bytes = textEncoder.encode(text);
                const text_mem = stackAlloc(bytes.length + 1);
                writeCString(text_mem, bytes);
                this.tgobj = fromPtr(wasmExports['tguy_from_utf8_ex'](
                    toPtr(text_mem), toPtr(bytes.length), spacing,
                    toPtr(stackAllocCString(space)), toPtr(-1),
                    toPtr(stackAllocCString(can)), toPtr(-1),
                    toPtr(stackAllocCString(right)), toPtr(-1),
                    toPtr(stackAllocCString(left)), toPtr(-1)
                ));
            } else {
                throw TypeError('text must be a string or array of strings');
            }

            if (stack !== null) {
                stackRestore(stack);
            }

            if (!this.tgobj) {
                throw RangeError('Out of memory');
            }

            this.nframes = wasmExports['tguy_get_frames_count'](toPtr(this.tgobj));
            this.frame = 0;
            this.first_element_frames_count = (spacing + 1) * 2;
        }

        /** @returns {void} */
        destructor() {
            wasmExports['tguy_free'](toPtr(this.tgobj));
        }

        /**
         * @param {number} i
         * @returns {void}
         * @throws RangeError
         */
        set_frame(i) {
            if (i < 0 || i >= this.nframes) {
                throw RangeError(`Bad index value ${i}, must be in range [0, ${this.nframes})`);
            }
            wasmExports['tguy_set_frame'](toPtr(this.tgobj), i);
            this.frame = i;
        }

        /**
         * @param sprite_pos
         * @param facing_right
         * @param element_index
         * @returns {number}
         * @throws RangeError
         */
        set_pos(sprite_pos, facing_right, element_index) {
            let frame = wasmExports['tguy_set_pos'](toPtr(this.tgobj), sprite_pos, facing_right, element_index);
            if (frame === -1) {
                throw RangeError(`Invalid position provided`);
            }
            return frame;
        }

        /** @return {{frame:number,sprite_pos:number,facing_right:number,element_index:number}} */
        get_frame_state() {
            const stack = stackSave();
            const mem = stackAlloc(4 * 4);
            const p_frame = mem, p_pos = mem + 4, p_facing_right = mem + 8, p_element_index = mem + 12;
            wasmExports['tguy_get_frame_state'](
                toPtr(this.tgobj), toPtr(p_frame), toPtr(p_pos), toPtr(p_facing_right), toPtr(p_element_index)
            );
            let ret = {
                'frame': readU32(p_frame),
                'sprite_pos': readU32(p_pos),
                'facing_right': readU32(p_facing_right),
                'element_index': readU32(p_element_index)
            };
            stackRestore(stack);
            return ret;
        }

        /** @returns {number} */
        get_current_frame() {
            return this.frame;
        }

        /** @returns {number} */
        get_frames_count() {
            return this.nframes;
        }

        /** @return {Array<{str:string,len:number}>} */
        get_arr() {
            let arrPtr = fromPtr(wasmExports['tguy_get_arr'](toPtr(this.tgobj), toPtr(0))), outArr = [];
            let strPtr;
            while ((strPtr = readPtr(arrPtr)) !== 0) {
                const strLen = readPtr(arrPtr + POINTER_SIZE);
                outArr.push({'str': decodeUtf8(strPtr, strLen), 'len': strLen});
                arrPtr += (POINTER_SIZE * 2);
            }

            return outArr;
        }

        /** @returns {number} */
        get_first_frame_for_element(element_index) {
            return element_index * (element_index + this.first_element_frames_count - 1);
        }

        /** @returns {string} */
        toString() {
            return readCString(fromPtr(wasmExports['tguy_get_string'](toPtr(this.tgobj), toPtr(0))));
        }

        /** @returns {{next: function(): {value: string?, done: boolean}}} */
        [Symbol.iterator]() {
            let index = 0;
            return {
                next: () => {
                    if (index < this.nframes) {
                        this.set_frame(index++);
                        return {
                            value: this.toString(), done: false
                        };
                    }
                    return {
                        value: null, done: true
                    };
                }
            };
        }
    }

    const prot = TGuy.prototype;
    /* make so that closures don't optimize or rename methods out */
    prot['destructor'] = prot.destructor;
    prot['set_frame'] = prot.set_frame;
    prot['get_current_frame'] = prot.get_current_frame;
    prot['get_frames_count'] = prot.get_frames_count;
    prot['get_arr'] = prot.get_arr;
    prot['get_first_frame_for_element'] = prot.get_first_frame_for_element;
    prot['get_frame_state'] = prot.get_frame_state;
    prot['set_pos'] = prot.set_pos;

    Module['TGuy'] = TGuy;
    Module['TGuyVersion'] = Number(wasmExports['tguy_get_version']());
    Module['TGuyWasmVersion'] = (TGUY_WASM_VER_MAJOR << 16) | (TGUY_WASM_VER_MINOR << 8) | TGUY_WASM_VER_PATCH;
})();
