"use strict";
const VEHICLE_SOURCE="https://ev-database.org/";
const VEHICLES=[
["byd-yuan-49","BYD","Yuan Plus","49,92 kWh (versión anterior)",49.92,1850,.75,"Perfil original; capacidad útil por confirmar"],
["byd-yuan-60","BYD","Yuan Plus","60,48 kWh",60.48,1850,.75,"Perfil original; capacidad útil por confirmar"],
["byd-mini-30","BYD","Dolphin Mini","30 kWh",30,1300,.65],
["byd-mini-38","BYD","Dolphin Mini","38 kWh",38,1370,.65],
["byd-dolphin-60","BYD","Dolphin","60 kWh",60.4,1730,.67],
["byd-seal-82","BYD","Seal","82,5 kWh RWD",82.5,2150,.52],
["byd-sealion-71","BYD","Sealion 7","71,8 kWh (nominal)",69,2280,.72],
["tesla-3-57","Tesla","Model 3","RWD Highland 2023–2025",57,1840,.50,"https://ev-database.org/car/1991/Tesla-Model-3-RWD"],
["tesla-3-lr","Tesla","Model 3","Long Range RWD 2024–2025",75,1900,.50,"https://ev-database.org/car/3034/Tesla-Model-3-Long-Range-RWD"],
["tesla-y-60","Tesla","Model Y","RWD Juniper 2025",60,2078,.60,"https://ev-database.org/car/3103/Tesla-Model-Y-RWD"],
["tesla-y-75","Tesla","Model Y","Long Range RWD 2024–2025",75,2100,.65,"https://ev-database.org/car/2186/Tesla-Model-Y-Long-Range-RWD"],
["mg-4-51","MG","MG4","Standard Range MY24–25",50.8,1720,.65,"https://ev-database.org/car/3619/MG-MG4-Standard-Range"],
["mg-4-64","MG","MG4","64 kWh MY22–25",61.7,1800,.65],
["mg-4-urban","MG","MG4 Urban","Standard Range MY26",41.9,1650,.66,"https://ev-database.org/car/3470/MG-MG4-Urban-Standard-Range"],
["mg-zs-51","MG","ZS EV","Standard Range 2021–2025",49,1660,.83,"https://ev-database.org/car/1540/MG-ZS-EV-Standard-Range"],
["mg-zs-72","MG","ZS EV","Long Range 72 kWh",68.3,1720,.83],
["hyundai-kona-48","Hyundai","Kona Electric","48 kWh MY24–25",48.4,1770,.71,"https://ev-database.org/car/1829/Hyundai-Kona-Electric-48-kWh"],
["hyundai-kona-65","Hyundai","Kona Electric","65 kWh MY24–25",65.4,1870,.71,"https://ev-database.org/car/1830/Hyundai-Kona-Electric-65-kWh"],
["hyundai-ioniq5-84","Hyundai","IONIQ 5","84 kWh RWD MY24",80,2100,.73,"https://ev-database.org/car/2236/Hyundai-IONIQ-5-84-kWh-RWD"],
["hyundai-inster-42","Hyundai","Inster","42 kWh nominal",39,1450,.65],
["kia-ev3-58","Kia","EV3","Standard Range 58,3 kWh nominal",55,1850,.70],
["kia-ev3-81","Kia","EV3","Long Range 81,4 kWh nominal",78,1950,.70],
["kia-ev5-64","Kia","EV5","64,2 kWh nominal",60,2050,.80],
["kia-ev6-84","Kia","EV6","84 kWh RWD nominal",80,2150,.66],
["kia-niro-64","Kia","Niro EV","64,8 kWh",64.8,1810,.73],
["volvo-ex30-51","Volvo","EX30","Single Motor MY24–26",49,1850,.71,"https://ev-database.org/car/1909/Volvo-EX30-Single-Motor"],
["volvo-ex30-69","Volvo","EX30","Single Motor Extended Range MY24–26",65,1900,.71,"https://ev-database.org/car/1910/Volvo-EX30-Single-Motor-ER"],
["volvo-ex40","Volvo","EX40","Single Motor MY26–27",67,2160,.82,"https://ev-database.org/car/3158/Volvo-EX40-Single-Motor"],
["nissan-leaf-40","Nissan","Leaf","40 kWh nominal",39,1660,.70],
["nissan-leaf-62","Nissan","Leaf","e+ 62 kWh nominal",59,1800,.70],
["renault-kwid","Renault","Kwid E-Tech","26,8 kWh nominal",26,1050,.70],
["renault-megane","Renault","Megane E-Tech","EV60 220 hp",60,1780,.66],
["vw-id4","Volkswagen","ID.4","Pro 77 kWh",77,2220,.76],
["gwm-ora03","GWM","ORA 03","47,8 kWh nominal",45,1630,.68],
["geely-ex2","Geely","EX2","39,4 kWh nominal",38,1400,.68],
["geely-ex5","Geely","EX5","60,2 kWh nominal",58,1900,.74],
["omoda-e5","Omoda","E5","60 kWh nominal",58,1850,.76],
["chevy-spark","Chevrolet","Spark EUV","41,9 kWh nominal",40,1400,.75],
["toyota-bz4x","Toyota","bZ4X","73,1 kWh nominal",69,2090,.75]
].map(([id,brand,model,version,capacity,mass,cda,source])=>({id,brand,model,version,capacity,mass,cda,source:source||"",crr:.011,eff:90,regen:65,regenKW:50}));
const CUSTOM_VEHICLE={id:"custom",brand:"Otro",model:"Personalizado",version:"Manual",capacity:50,mass:1800,cda:.75,crr:.011,eff:90,regen:65,regenKW:50,source:""};
function vehicleById(id){return VEHICLES.find(v=>v.id===id)||CUSTOM_VEHICLE}
function migrateVehicleId(id){if(id==null||id===""||String(id)==="49.92")return "byd-yuan-49";if(String(id)==="60.48")return "byd-yuan-60";return vehicleById(id).id}
function vehicleName(id){const v=vehicleById(id);return v.id==="custom"?"Vehículo personalizado":v.brand+" "+v.model+" · "+v.version}
function vehicleOptions(brand,model){return [...VEHICLES,CUSTOM_VEHICLE].filter(v=>(!brand||v.brand===brand)&&(!model||v.model===model))}
