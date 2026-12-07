import {GoogleMosqueMap,googleMapConfigured} from './GoogleMosqueMap'
import {OsmMosqueMap} from './OsmMosqueMap'
import type {Position} from '@/lib/osmMosques'
export function InAppMosqueMap(props:{district?:string;initial?:Position|null;chooseLocation?:boolean;venueOnly?:boolean;onPick?:(p:Position)=>void}){
  return googleMapConfigured?<GoogleMosqueMap {...props}/>:<OsmMosqueMap {...props}/>
}
