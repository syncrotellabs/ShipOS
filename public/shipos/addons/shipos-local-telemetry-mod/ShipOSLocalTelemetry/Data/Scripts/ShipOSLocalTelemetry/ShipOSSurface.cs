using Sandbox.Game.Entities;
using Sandbox.ModAPI;
using System;
using System.Collections.Generic;
using System.Text;
using VRage.Game.ModAPI;
using VRageMath;

namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        private const double SurfaceSurveyRange = 2000.0;
        private int _surfaceTicks, _surfaceCandidate;
        private MyPlanet _surfacePlanet;
        private string _surfaceStatus = "standby-high-altitude";
        private List<ShipOSSurfaceGrid.Point> _surfaceCandidates = new List<ShipOSSurfaceGrid.Point>();
        private readonly Dictionary<string, SurfaceReturn> _surfaceRecent = new Dictionary<string, SurfaceReturn>();
        private readonly Dictionary<string, SurfaceReturn> _surfacePending = new Dictionary<string, SurfaceReturn>();
        private readonly List<IHitInfo> _surfaceHits = new List<IHitInfo>();
        private sealed class SurfaceReturn
        {
            public ShipOSSurfaceGrid.Point Index;
            public Vector3D Position;
            public string Source;
            public DateTime At;
        }

        private void ResetSurfaceSurvey()
        {
            _surfacePlanet=null; _surfaceCandidates.Clear(); _surfaceRecent.Clear(); _surfacePending.Clear(); _surfaceHits.Clear(); _surfaceCandidate=0;
        }

        // Game-thread only. At most four model queries and two physics rays every six
        // simulation ticks; no prefetch, remote grid scans, or whole-planet traversal.
        private void StepSurfaceSurvey()
        {
            _surfaceTicks++;
            if(_surfaceTicks%6!=0 || MyAPIGateway.Session==null) return;
            var controller=GetControlledEntity() as Sandbox.ModAPI.IMyShipController;
            if(controller==null) { ResetSurfaceSurvey(); return; }
            Vector3D position=controller.GetPosition();
            if(controller.GetNaturalGravity().LengthSquared()<0.0001) { ResetSurfaceSurvey(); return; }
            MyPlanet planet=MyGamePruningStructure.GetClosestPlanet(position);
            if(planet==null || planet.Closed || double.IsNaN(planet.AverageRadius) || planet.AverageRadius<100.0 || planet.AverageRadius>10000000.0) { ResetSurfaceSurvey(); return; }
            if(_surfacePlanet==null || _surfacePlanet.EntityId!=planet.EntityId) { ResetSurfaceSurvey(); _surfacePlanet=planet; }
            double altitude;
            if(!controller.TryGetPlanetElevation(Sandbox.ModAPI.Ingame.MyPlanetElevation.Surface,out altitude) || altitude>12000.0)
            { _surfaceStatus="standby-high-altitude"; return; }
            _surfaceStatus="surveying";
            Vector3D center=planet.PositionComp.GetPosition();
            if(_surfaceTicks%120==0 || _surfaceCandidates.Count==0)
            {
                Vector3D relative=position-center;
                _surfaceCandidates=ShipOSSurfaceGrid.Nearby(relative.X,relative.Y,relative.Z,planet.AverageRadius,SurfaceSurveyRange);
                if(_surfaceCandidate>=_surfaceCandidates.Count) _surfaceCandidate=0;
                if(_surfaceRecent.Count>4096) _surfaceRecent.Clear();
            }
            int queries=0, rays=0, examined=0;
            DateTime now=DateTime.UtcNow;
            while(_surfaceCandidates.Count>0 && queries<4 && examined<_surfaceCandidates.Count)
            {
                if(_surfaceCandidate>=_surfaceCandidates.Count) _surfaceCandidate=0;
                var index=_surfaceCandidates[_surfaceCandidate++]; examined++;
                SurfaceReturn previous;
                if(_surfaceRecent.TryGetValue(index.Key,out previous) && (now-previous.At).TotalSeconds<30.0) continue;
                queries++;
                try
                {
                    Vector3D radial=new Vector3D(index.X,index.Y,index.Z);
                    Vector3D probe=center+radial*(planet.AverageRadius*1.25+1000.0);
                    Vector3D surface=planet.GetClosestSurfacePointGlobal(ref probe);
                    string source="model";
                    if(MyAPIGateway.Physics!=null && rays<2 && Vector3D.Distance(surface,position)<4000.0)
                    {
                        rays++;
                        Vector3D start=surface+radial*750.0, end=surface-radial*750.0;
                        _surfaceHits.Clear();
                        MyAPIGateway.Physics.CastRay(start,end,_surfaceHits,0);
                        double nearest=double.MaxValue;
                        for(int hitIndex=0;hitIndex<_surfaceHits.Count;hitIndex++)
                        {
                            IHitInfo hit=_surfaceHits[hitIndex];
                            MyVoxelBase voxel=hit==null?null:hit.HitEntity as MyVoxelBase;
                            if(voxel==null || voxel.RootVoxel==null || voxel.RootVoxel.EntityId!=planet.EntityId) continue;
                            double distance=Vector3D.DistanceSquared(start,hit.Position);
                            if(distance<nearest) { nearest=distance; surface=hit.Position; source="physics"; }
                        }
                    }
                    double radius=Vector3D.Distance(surface,center);
                    if(double.IsNaN(radius) || double.IsInfinity(radius) || radius<planet.AverageRadius*0.5 || radius>planet.AverageRadius*1.5) continue;
                    if(Vector3D.Distance((surface-center)/radius*planet.AverageRadius,radial*planet.AverageRadius)>ShipOSSurfaceGrid.Spacing*2.0) continue;
                    var sample=new SurfaceReturn { Index=index, Position=surface, Source=source, At=now };
                    _surfaceRecent[index.Key]=sample;
                    if(_surfacePending.Count<128 || _surfacePending.ContainsKey(index.Key)) _surfacePending[index.Key]=sample;
                }
                catch { /* Unavailable terrain remains unknown; never fabricate a zero-height return. */ }
            }
        }

        private void AppendSurfaceSurvey(StringBuilder packet)
        {
            AppendNumber(packet,"surfaceProtocol",1,true);
            if(_surfacePlanet==null || _surfacePlanet.Closed) return;
            Vector3D center=_surfacePlanet.PositionComp.GetPosition();
            string name=SafeName(_surfacePlanet,"Planet");
            var cleanName=new StringBuilder();
            foreach(char character in name) if(!char.IsControl(character)) cleanName.Append(character);
            name=cleanName.ToString().Trim();
            if(name.Length==0) name="Planet";
            if(name.Length>120) name=name.Substring(0,120);
            packet.Append(",\"surfaceSurvey\":{\"version\":1,\"planet\":{");
            AppendString(packet,"id","se-planet-"+_surfacePlanet.EntityId,false);
            AppendString(packet,"name",name,true);
            packet.Append(",\"center\":{"); AppendNumber(packet,"x",center.X,false); AppendNumber(packet,"y",center.Y,true); AppendNumber(packet,"z",center.Z,true); packet.Append('}');
            AppendNumber(packet,"radius",_surfacePlanet.AverageRadius,true);
            AppendNumber(packet,"divisions",Math.Ceiling(2.0*_surfacePlanet.AverageRadius/ShipOSSurfaceGrid.Spacing),true);
            packet.Append('}'); AppendString(packet,"status",_surfaceStatus,true); packet.Append(",\"cells\":[");
            int written=0;
            foreach(var sample in _surfacePending.Values)
            {
                if(written++>0) packet.Append(',');
                packet.Append('{');
                AppendNumber(packet,"face",sample.Index.Face,false); AppendNumber(packet,"i",sample.Index.I,true); AppendNumber(packet,"j",sample.Index.J,true);
                AppendNumber(packet,"x",sample.Position.X,true); AppendNumber(packet,"y",sample.Position.Y,true); AppendNumber(packet,"z",sample.Position.Z,true);
                AppendString(packet,"source",sample.Source,true); AppendString(packet,"sampledAt",sample.At.ToString("o",System.Globalization.CultureInfo.InvariantCulture),true);
                packet.Append('}');
            }
            packet.Append("]}");
        }
    }
}
