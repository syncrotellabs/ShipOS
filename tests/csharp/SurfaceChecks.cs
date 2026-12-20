using System;
using System.Text;
using System.Collections.Generic;
using System.Globalization;
using VRageMath;
using Sandbox.Game.Entities;
using Sandbox.ModAPI;
using ShipOSLocalTelemetry;

class SurfaceChecks
{
    static void Check(bool value,string name) { if(!value) throw new Exception(name); }
    static void Main()
    {
        foreach(var axis in new[]{new Vector3D(1,0,0),new Vector3D(0,1,0),new Vector3D(0,-1,0),new Vector3D(1,1,1)})
        {
            var points=ShipOSSurfaceGrid.Nearby(axis.X,axis.Y,axis.Z,60000,2000);
            Check(points.Count>100 && points.Count<=2048,"bounded survey at poles and seams");
            var keys=new HashSet<string>();
            foreach(var p in points) Check(keys.Add(p.Key) && Math.Abs(p.X*p.X+p.Y*p.Y+p.Z*p.Z-1)<1e-8 && p.Distance<=2250,"unit, unique, in-range point");
        }
        var session=new ShipOSLocalTelemetrySession();
        string output="";
        for(int i=0;i<1200;i++)
        {
            int models=MyGamePruningStructure.Planet.Queries,rays=MyAPIGateway.Physics.Rays;
            session.Step();
            Check(MyGamePruningStructure.Planet.Queries-models<=4 && MyAPIGateway.Physics.Rays-rays<=2,"per-tick query budgets");
            if(i%120==0) output+=session.Serialize();
        }
        output+=session.Serialize();
        Check(output.Contains("\"surfaceProtocol\":1") && output.Contains("\"surfaceSurvey\"") && output.Contains("\"physics\"") && output.Contains("\"model\""),"both measured and estimated samples emitted");
        Check(session.Serialize().Contains("\"cells\":[]"),"delta clears after serialization");
        session.Controller.Altitude=13000;
        for(int i=0;i<6;i++) session.Step();
        Check(session.Serialize().Contains("standby-high-altitude"),"ceiling standby");
        session.Controller.Gravity=false;
        for(int i=0;i<6;i++) session.Step();
        Check(!session.Serialize().Contains("surfaceSurvey"),"no survey outside planetary gravity");
        session.Controller.Gravity=true;MyGamePruningStructure.Planet.AverageRadius=double.NaN;
        for(int i=0;i<6;i++) session.Step();
        Check(!session.Serialize().Contains("surfaceSurvey"),"invalid planet cannot poison packet");
        Console.WriteLine("Surface C# 5 checks passed (game API doubles; not an in-game integration test).");
    }
}
namespace ShipOSLocalTelemetry
{
    public partial class ShipOSLocalTelemetrySession
    {
        public FakeController Controller=new FakeController();
        public object GetControlledEntity(){return Controller;}
        public void Step(){StepSurfaceSurvey();}
        public string Serialize(){var result=new StringBuilder("{\"test\":true");AppendSurfaceSurvey(result);_surfacePending.Clear();return result.Append('}').ToString();}
        static string SafeName(object entity,string fallback){return "EarthLike";}
        static void AppendNumber(StringBuilder b,string key,double value,bool comma){if(comma)b.Append(',');b.Append('"').Append(key).Append("\":").Append(value.ToString("R",CultureInfo.InvariantCulture));}
        static void AppendString(StringBuilder b,string key,string value,bool comma){if(comma)b.Append(',');b.Append('"').Append(key).Append("\":\"").Append(value).Append('"');}
    }
}
public class FakeController:IMyShipController
{
    public double Altitude=1000;public bool Gravity=true;
    public Vector3D GetPosition(){return new Vector3D(61000,0,0);}
    public Vector3D GetNaturalGravity(){return new Vector3D(Gravity?-1:0,0,0);}
    public bool TryGetPlanetElevation(Sandbox.ModAPI.Ingame.MyPlanetElevation elevation,out double value){value=Altitude;return true;}
}
namespace Sandbox.ModAPI.Ingame { public enum MyPlanetElevation {Surface} }
namespace Sandbox.ModAPI
{
    public interface IMyShipController {Vector3D GetPosition();Vector3D GetNaturalGravity();bool TryGetPlanetElevation(Ingame.MyPlanetElevation elevation,out double value);}
    public static class MyAPIGateway {public static object Session=new object();public static FakePhysics Physics=new FakePhysics();}
    public class FakePhysics
    {
        public int Rays;
        public void CastRay(Vector3D a,Vector3D b,List<VRage.Game.ModAPI.IHitInfo> hits,int layer)
        {Rays++;hits.Add(new FakeHit{Position=(a+b)/2,HitEntity=MyGamePruningStructure.Planet});}
    }
    public class FakeHit:VRage.Game.ModAPI.IHitInfo {public Vector3D Position{get;set;}public object HitEntity{get;set;}}
}
namespace VRage.Game.ModAPI {public interface IHitInfo {Vector3D Position{get;}object HitEntity{get;}}}
namespace Sandbox.Game.Entities
{
    public class MyVoxelBase {public long EntityId=123;public MyVoxelBase RootVoxel{get{return this;}}}
    public class MyPlanet:MyVoxelBase
    {
        public int Queries;public bool Closed;public double AverageRadius=60000;public FakePosition PositionComp=new FakePosition();
        public Vector3D GetClosestSurfacePointGlobal(ref Vector3D point){Queries++;return point/Math.Sqrt(point.LengthSquared())*AverageRadius;}
    }
    public class FakePosition {public Vector3D GetPosition(){return new Vector3D(0,0,0);}}
    public static class MyGamePruningStructure {public static MyPlanet Planet=new MyPlanet();public static MyPlanet GetClosestPlanet(Vector3D p){return Planet;}}
}
namespace VRageMath
{
    public struct Vector3D
    {
        public double X,Y,Z;
        public Vector3D(double x,double y,double z){X=x;Y=y;Z=z;}
        public double LengthSquared(){return X*X+Y*Y+Z*Z;}
        public static double Distance(Vector3D a,Vector3D b){return Math.Sqrt((a-b).LengthSquared());}
        public static double DistanceSquared(Vector3D a,Vector3D b){return (a-b).LengthSquared();}
        public static Vector3D operator+(Vector3D a,Vector3D b){return new Vector3D(a.X+b.X,a.Y+b.Y,a.Z+b.Z);}
        public static Vector3D operator-(Vector3D a,Vector3D b){return new Vector3D(a.X-b.X,a.Y-b.Y,a.Z-b.Z);}
        public static Vector3D operator*(Vector3D a,double n){return new Vector3D(a.X*n,a.Y*n,a.Z*n);}
        public static Vector3D operator/(Vector3D a,double n){return new Vector3D(a.X/n,a.Y/n,a.Z/n);}
    }
}
