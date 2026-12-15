'use client';
import {createContext} from 'react';
import {NO_TEXTURES,type TextureImages} from '@/lib/textures';
/** 0.8.40: the real texture images the viewer draws (the offline editor provides them; the web app draws flat colors). */
export const TextureContext=createContext<TextureImages>(NO_TEXTURES);
