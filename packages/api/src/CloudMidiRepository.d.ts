import { type Firestore } from "firebase/firestore";
import { type Functions } from "firebase/functions";
import type { ICloudMidiRepository } from "./ICloudMidiRepository.js";
export declare const createCloudMidiRepository: (firestore: Firestore, functions: Functions) => ICloudMidiRepository;
