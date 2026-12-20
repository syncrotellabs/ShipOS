using System;
using System.Collections.Generic;

namespace ShipOSLocalTelemetry
{
    // Pure cube-grid math, also exercised by the stand-alone C# checks.
    public static class ShipOSSurfaceGrid
    {
        public const double Spacing = 250.0;
        public sealed class Point
        {
            public int Face, I, J;
            public double X, Y, Z, Distance;
            public string Key { get { return Face + ":" + I + ":" + J; } }
        }
        public static Point Direction(int face, int i, int j, int divisions)
        {
            double u = -1.0 + 2.0 * i / divisions, v = -1.0 + 2.0 * j / divisions;
            double x = face < 2 ? (face == 0 ? 1.0 : -1.0) : u;
            double y = face < 2 ? u : face < 4 ? (face == 2 ? 1.0 : -1.0) : v;
            double z = face < 4 ? v : (face == 4 ? 1.0 : -1.0);
            double size = Math.Sqrt(x*x+y*y+z*z);
            return new Point { Face=face,I=i,J=j,X=x/size,Y=y/size,Z=z/size };
        }
        public static List<Point> Nearby(double x, double y, double z, double radius, double range)
        {
            var result = new List<Point>();
            double size = Math.Sqrt(x*x+y*y+z*z);
            if (size < 1.0 || radius < 100.0 || radius > 10000000.0) return result;
            x/=size; y/=size; z/=size;
            int n=(int)Math.Ceiling(2.0*radius/Spacing);
            // Bounds scale with radius; six faces include seams without a longitude wrap.
            int extent=(int)Math.Ceiling(range/radius*n*2.0)+2;
            for(int face=0;face<6;face++)
            {
                double dominant=face<2?x:face<4?y:z;
                dominant*=face%2==0?1.0:-1.0;
                if(dominant<0.35) continue;
                double u=(face<2?y:x)/dominant, v=(face<4?z:y)/dominant;
                int ci=(int)Math.Round((u+1.0)*n/2.0), cj=(int)Math.Round((v+1.0)*n/2.0);
                for(int i=Math.Max(0,ci-extent);i<=Math.Min(n,ci+extent);i++)
                for(int j=Math.Max(0,cj-extent);j<=Math.Min(n,cj+extent);j++)
                {
                    Point p=Direction(face,i,j,n);
                    p.Distance=radius*Math.Sqrt((p.X-x)*(p.X-x)+(p.Y-y)*(p.Y-y)+(p.Z-z)*(p.Z-z));
                    if(p.Distance<=range+Spacing) result.Add(p);
                }
            }
            result.Sort((a,b)=>a.Distance.CompareTo(b.Distance));
            if(result.Count>2048) result.RemoveRange(2048,result.Count-2048);
            return result;
        }
    }
}
